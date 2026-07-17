'use strict';
const D = require('./lib');

module.exports = function build({ difyNode, prompt }) {
  const X = (i) => 30 + i * 300;

  const nodes = [
    D.startNode('start1', [X(0), 300], [
      D.textVar('symbol', 'Stock symbol (e.g. RELIANCE, NIFTY)', { required: true, maxLength: 32 }),
      D.textVar('exchange', 'Exchange: NSE or BSE (default NSE)', { maxLength: 8 }),
      D.numberVar('capital', 'Capital in INR (default 100000)'),
      D.numberVar('risk_percent', 'Risk % per trade (default 1, max 2)'),
    ]),

    D.codeNode('norm1', [X(1), 300], 'Normalize Input', difyNode('wf1_normalize'), {
      symbol: ['start1', 'symbol'],
      exchange: ['start1', 'exchange'],
      capital: ['start1', 'capital'],
      risk_percent: ['start1', 'risk_percent'],
    }, {
      status: 'string', error: 'string', cfg_json: 'string',
      symbol_out: 'string', exchange_label: 'string',
      yahoo_symbol_enc: 'string', news_query_enc: 'string',
      capital_out: 'number', risk_percent_out: 'number', risk_amount: 'number',
    }),

    D.ifNode('ifinput1', [X(2), 300], 'Input Valid?', ['norm1', 'status']),
    D.endNode('endbad1', [X(3), 520], 'End - Bad Request', [
      ['status', ['norm1', 'status']],
      ['error', ['norm1', 'error']],
    ]),

    D.httpNode('httpdaily1', [X(3), 220], 'Fetch Daily OHLCV', {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/{{#norm1.yahoo_symbol_enc#}}?range=1y&interval=1d',
    }),
    D.httpNode('httpintra1', [X(4), 220], 'Fetch Intraday 15m', {
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/{{#norm1.yahoo_symbol_enc#}}?range=5d&interval=15m',
    }),

    D.codeNode('engine1', [X(5), 220], 'Compute Indicators & SMC', difyNode('wf1_engine'), {
      cfg_json: ['norm1', 'cfg_json'],
      daily_body: ['httpdaily1', 'body'],
      intraday_body: ['httpintra1', 'body'],
    }, {
      status: 'string', error: 'string', summary_json: 'string',
      quote_json: 'string', daily_json: 'string', instrument_json: 'string',
    }),

    D.ifNode('ifdata1', [X(6), 220], 'Data Valid?', ['engine1', 'status']),
    D.endNode('enddata1', [X(7), 440], 'End - Data Error', [
      ['status', ['engine1', 'status']],
      ['error', ['engine1', 'error']],
    ]),

    D.httpNode('httpnews1', [X(7), 140], 'Fetch News RSS', {
      url: 'https://news.google.com/rss/search?q={{#norm1.news_query_enc#}}&hl=en-IN&gl=IN&ceid=IN:en',
    }),
    D.codeNode('news1', [X(8), 140], 'Parse News RSS', difyNode('parse_news'), {
      body: ['httpnews1', 'body'],
    }, { news_json: 'string' }),

    D.llmNode('llmstruct1', [X(9), 140], 'SMC Structure Analyst', prompt('smc_structure_analyst'),
      'Instrument: {{#norm1.symbol_out#}} ({{#norm1.exchange_label#}})\n\nComputed market data (all valid price levels are in here):\n{{#engine1.summary_json#}}', 0.2),

    D.llmNode('llmctx1', [X(10), 140], 'News & Context Analyst', prompt('news_context_analyst'),
      'Instrument: {{#norm1.symbol_out#}} ({{#norm1.exchange_label#}})\n\nMarket snapshot:\n{{#engine1.quote_json#}}\n\nInstrument meta:\n{{#engine1.instrument_json#}}\n\nRecent headlines (unverified):\n{{#news1.news_json#}}', 0.2),

    D.llmNode('llmplan1', [X(11), 140], 'Trade Plan Strategist', prompt('trade_plan_strategist'),
      'Instrument: {{#norm1.symbol_out#}} ({{#norm1.exchange_label#}})\nCaller risk inputs: capital INR {{#norm1.capital_out#}}, risk {{#norm1.risk_percent_out#}}% (risk amount INR {{#norm1.risk_amount#}})\n\nComputed market data (the ONLY source of valid price levels):\n{{#engine1.summary_json#}}\n\nAgent 1 — structural read:\n{{#llmstruct1.text#}}\n\nAgent 2 — news & context read:\n{{#llmctx1.text#}}', 0.2),

    D.llmNode('llmrisk1', [X(12), 140], 'Risk Manager Audit', prompt('risk_manager'),
      'Caller risk inputs: capital INR {{#norm1.capital_out#}}, risk {{#norm1.risk_percent_out#}}%, risk amount INR {{#norm1.risk_amount#}}\n\nStrategist output to audit:\n{{#llmplan1.text#}}\n\nComputed technicals it was based on (level provenance + ATR):\n{{#engine1.quote_json#}}\n{{#engine1.daily_json#}}\n\nStructural read (for 5.3 alignment check):\n{{#llmstruct1.text#}}', 0.1),

    D.codeNode('asm1', [X(13), 140], 'Assemble Report', difyNode('wf1_assemble'), {
      cfg_json: ['norm1', 'cfg_json'],
      summary_json: ['engine1', 'summary_json'],
      news_json: ['news1', 'news_json'],
      structure_text: ['llmstruct1', 'text'],
      context_text: ['llmctx1', 'text'],
      plan_text: ['llmplan1', 'text'],
      audit_text: ['llmrisk1', 'text'],
    }, { report_json: 'string', verdict: 'string' }),

    D.endNode('endok1', [X(14), 140], 'End - Report', [
      ['verdict', ['asm1', 'verdict']],
      ['report', ['asm1', 'report_json']],
    ]),
  ];

  const edges = D.buildEdges(nodes, [
    ['start1', 'norm1'],
    ['norm1', 'ifinput1'],
    ['ifinput1', 'httpdaily1', 'true'],
    ['ifinput1', 'endbad1', 'false'],
    ['httpdaily1', 'httpintra1'],
    ['httpintra1', 'engine1'],
    ['engine1', 'ifdata1'],
    ['ifdata1', 'httpnews1', 'true'],
    ['ifdata1', 'enddata1', 'false'],
    ['httpnews1', 'news1'],
    ['news1', 'llmstruct1'],
    ['llmstruct1', 'llmctx1'],
    ['llmctx1', 'llmplan1'],
    ['llmplan1', 'llmrisk1'],
    ['llmrisk1', 'asm1'],
    ['asm1', 'endok1'],
  ]);

  return {
    filename: '01-stock-analysis-agent.yml',
    doc: D.appShell({
      name: '01 — AI Stock Analysis Agent (NSE/BSE, SMC + OODA)',
      description: 'Multi-agent NSE/BSE stock analysis: Yahoo OHLCV -> deterministic indicator & SMC engine -> news -> 4 sequential Gemini agents -> structured JSON report. Educational decision-support; the AI never invents price levels.',
      icon: '📊',
      graph: { nodes, edges },
    }),
  };
};
