'use strict';
const L = require('./lib');

module.exports = function build({ node, prompt }) {
  const nodes = [];
  const connections = {};

  nodes.push(L.sticky('Note - Setup', [-1500, -60], [
    '## 02 — 9:20 ATM Short Straddle Day Plan',
    '',
    'Rules engine for the classic 9:20 NIFTY short straddle:',
    'ATM CE+PE sold at 09:20 IST, **leg-wise SL** (default 25%),',
    'no re-entry, hard time exit 15:15 IST, event-day exclusion.',
    '',
    '**Call it:**',
    '```',
    'POST /webhook/straddle-920',
    '{ "index": "NIFTY", "capital": 200000, "lots": 1,',
    '  "sl_percent": 25, "event_day": false,',
    '  "events": [] }',
    '```',
    'Set the Gemini credential on the model node.',
    'NSE option-chain premiums are fetched best-effort; when blocked,',
    'the plan ships SL *formulas* instead of fabricated premiums.',
    '',
    '⚠️ Lot sizes / expiry weekdays change by circular — verify the',
    'constants in **Normalize Straddle Input** against current NSE rules.',
  ].join('\n'), 440, 420, 4));

  nodes.push(L.webhook('Webhook - Straddle Plan', [-1460, 420], 'straddle-920'));
  nodes.push(L.code('Normalize Straddle Input', [-1240, 420], node('wf2_normalize_input')));
  nodes.push(L.ifBoolean('Input Valid?', [-1020, 420], '={{ $json.valid }}'));
  nodes.push(L.respond('Respond - Bad Request', [-800, 620],
    "={{ JSON.stringify({ status: 'error', error: $json.error }) }}", 400));

  nodes.push(L.http('Fetch Index Spot', [-800, 320], {
    url: "=https://query1.finance.yahoo.com/v8/finance/chart/{{ encodeURIComponent($json.contract.yahoo) }}",
    query: [['range', '5d'], ['interval', '15m']],
  }));
  nodes.push(L.http('Fetch India VIX', [-580, 320], {
    url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5EINDIAVIX',
    query: [['range', '5d'], ['interval', '1d']],
  }));
  nodes.push(L.http('Fetch NSE Option Chain', [-360, 320], {
    url: "=https://www.nseindia.com/api/option-chain-indices?symbol={{ $('Normalize Straddle Input').first().json.index }}",
    headers: [
      ['Accept', 'application/json, text/plain, */*'],
      ['Accept-Language', 'en-US,en;q=0.9'],
      ['Referer', 'https://www.nseindia.com/option-chain'],
    ],
  }));

  nodes.push(L.code('Compute Straddle Plan', [-140, 320], node('wf2_compute_straddle')));
  nodes.push(L.ifBoolean('Plan Valid?', [80, 320], '={{ $json.valid }}'));
  nodes.push(L.respond('Respond - Data Error', [300, 520],
    "={{ JSON.stringify({ status: 'error', error: $json.error }) }}", 502));

  nodes.push(L.agent('Straddle Risk Officer', [300, 220], prompt('straddle_risk_officer'),
    "=Audit this computed 9:20 straddle day plan and produce the day-plan narrative:\n\n{{ JSON.stringify($('Compute Straddle Plan').first().json) }}"));
  nodes.push(L.gemini('Gemini - Straddle Model', [300, 440], 0.1));

  nodes.push(L.code('Assemble Straddle Plan', [560, 220], node('wf2_assemble_plan')));
  nodes.push(L.respond('Respond - Day Plan', [780, 220], '={{ JSON.stringify($json, null, 2) }}'));

  L.connectMain(connections, 'Webhook - Straddle Plan', 'Normalize Straddle Input');
  L.connectMain(connections, 'Normalize Straddle Input', 'Input Valid?');
  L.connectMain(connections, 'Input Valid?', 'Fetch Index Spot', 0);
  L.connectMain(connections, 'Input Valid?', 'Respond - Bad Request', 1);
  L.connectMain(connections, 'Fetch Index Spot', 'Fetch India VIX');
  L.connectMain(connections, 'Fetch India VIX', 'Fetch NSE Option Chain');
  L.connectMain(connections, 'Fetch NSE Option Chain', 'Compute Straddle Plan');
  L.connectMain(connections, 'Compute Straddle Plan', 'Plan Valid?');
  L.connectMain(connections, 'Plan Valid?', 'Straddle Risk Officer', 0);
  L.connectMain(connections, 'Plan Valid?', 'Respond - Data Error', 1);
  L.connectMain(connections, 'Straddle Risk Officer', 'Assemble Straddle Plan');
  L.connectMain(connections, 'Assemble Straddle Plan', 'Respond - Day Plan');
  L.connectModel(connections, 'Gemini - Straddle Model', 'Straddle Risk Officer');

  return {
    filename: '02-straddle-920-dayplan.json',
    name: '02 — 9:20 Short Straddle Day Plan (NIFTY, rules + risk audit)',
    nodes, connections,
  };
};
