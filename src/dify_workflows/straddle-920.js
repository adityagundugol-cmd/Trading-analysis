'use strict';
const D = require('./lib');

const NSE_HEADERS = [
  D.YAHOO_UA,
  'Accept:application/json, text/plain, */*',
  'Accept-Language:en-US,en;q=0.9',
  'Referer:https://www.nseindia.com/option-chain',
].join('\n');

module.exports = function build({ difyNode, prompt }) {
  const X = (i) => 30 + i * 300;

  const nodes = [
    D.startNode('start2', [X(0), 300], [
      D.textVar('index', 'Index: NIFTY or BANKNIFTY (default NIFTY)', { maxLength: 16 }),
      D.numberVar('capital', 'Capital in INR (default 200000)'),
      D.numberVar('lots', 'Lots (default 1)'),
      D.numberVar('sl_percent', 'Stop-loss % per leg (default 25)'),
      D.numberVar('margin_per_lot', 'Margin estimate per lot INR (default 175000)'),
      D.textVar('event_day', 'Event day? true/false (default false)', { maxLength: 8 }),
      D.paragraphVar('events', 'Known events today, one per line (empty = none flagged)'),
    ]),

    D.codeNode('norm2', [X(1), 300], 'Normalize Straddle Input', difyNode('wf2_normalize'), {
      index: ['start2', 'index'],
      capital: ['start2', 'capital'],
      lots: ['start2', 'lots'],
      sl_percent: ['start2', 'sl_percent'],
      margin_per_lot: ['start2', 'margin_per_lot'],
      event_day: ['start2', 'event_day'],
      events: ['start2', 'events'],
    }, {
      status: 'string', error: 'string', cfg_json: 'string',
      index_out: 'string', yahoo_symbol_enc: 'string',
    }),

    D.ifNode('ifinput2', [X(2), 300], 'Input Valid?', ['norm2', 'status']),
    D.endNode('endbad2', [X(3), 520], 'End - Bad Request', [
      ['status', ['norm2', 'status']],
      ['error', ['norm2', 'error']],
    ]),

    D.httpNode('httpspot2', [X(3), 220], 'Fetch Index Spot', {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/{{#norm2.yahoo_symbol_enc#}}?range=5d&interval=15m',
    }),
    D.httpNode('httpvix2', [X(4), 220], 'Fetch India VIX', {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5EINDIAVIX?range=5d&interval=1d',
    }),
    D.httpNode('httpchain2', [X(5), 220], 'Fetch NSE Option Chain', {
      url: 'https://www.nseindia.com/api/option-chain-indices?symbol={{#norm2.index_out#}}',
      headers: NSE_HEADERS,
      timeoutRead: 15,
    }),

    D.codeNode('comp2', [X(6), 220], 'Compute Straddle Plan', difyNode('wf2_compute'), {
      cfg_json: ['norm2', 'cfg_json'],
      spot_body: ['httpspot2', 'body'],
      vix_body: ['httpvix2', 'body'],
      chain_body: ['httpchain2', 'body'],
    }, { status: 'string', error: 'string', plan_json: 'string' }),

    D.ifNode('ifplan2', [X(7), 220], 'Plan Valid?', ['comp2', 'status']),
    D.endNode('enddata2', [X(8), 440], 'End - Data Error', [
      ['status', ['comp2', 'status']],
      ['error', ['comp2', 'error']],
    ]),

    D.llmNode('llmofficer2', [X(8), 140], 'Straddle Risk Officer', prompt('straddle_risk_officer'),
      'Audit this computed 9:20 straddle day plan and produce the day-plan narrative:\n\n{{#comp2.plan_json#}}', 0.1),

    D.codeNode('asm2', [X(9), 140], 'Assemble Straddle Plan', difyNode('wf2_assemble'), {
      plan_json: ['comp2', 'plan_json'],
      officer_text: ['llmofficer2', 'text'],
    }, { report_json: 'string', verdict: 'string' }),

    D.endNode('endok2', [X(10), 140], 'End - Day Plan', [
      ['verdict', ['asm2', 'verdict']],
      ['report', ['asm2', 'report_json']],
    ]),
  ];

  const edges = D.buildEdges(nodes, [
    ['start2', 'norm2'],
    ['norm2', 'ifinput2'],
    ['ifinput2', 'httpspot2', 'true'],
    ['ifinput2', 'endbad2', 'false'],
    ['httpspot2', 'httpvix2'],
    ['httpvix2', 'httpchain2'],
    ['httpchain2', 'comp2'],
    ['comp2', 'ifplan2'],
    ['ifplan2', 'llmofficer2', 'true'],
    ['ifplan2', 'enddata2', 'false'],
    ['llmofficer2', 'asm2'],
    ['asm2', 'endok2'],
  ]);

  return {
    filename: '02-straddle-920-dayplan.yml',
    doc: D.appShell({
      name: '02 — 9:20 Short Straddle Day Plan (NIFTY, rules + risk audit)',
      description: 'Rules engine for the 9:20 ATM short straddle: ATM strike, expiry/DTE, leg-wise SL math, breakevens, margin, event-day/VIX/gap checklist, AI risk-officer audit. Ships SL formulas (never fabricated premiums) when the NSE chain is blocked.',
      icon: '⚖️',
      graph: { nodes, edges },
    }),
  };
};
