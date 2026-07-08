'use strict';
const L = require('./lib');

module.exports = function build({ node, prompt }) {
  const nodes = [];
  const connections = {};

  // ---------------------------------------------------------------- canvas --
  nodes.push(L.sticky('Note - Setup', [-1720, -80], [
    '## 01 — AI Stock Analysis Agent (NSE/BSE)',
    '',
    '**Setup (one time):**',
    '1. Create a free Gemini API key at aistudio.google.com',
    '2. Open any Gemini model node below → Credential → create **Google Gemini(PaLM) Api** credential with that key',
    '3. Assign the same credential to all four Gemini nodes',
    '4. Activate the workflow',
    '',
    '**Call it:**',
    '```',
    'POST /webhook/analyze-stock',
    '{ "symbol": "RELIANCE", "exchange": "NSE",',
    '  "capital": 500000, "risk_percent": 1 }',
    '```',
    'Indices: NIFTY, BANKNIFTY, SENSEX. BSE stocks: `"exchange": "BSE"`.',
  ].join('\n'), 420, 360, 4));

  nodes.push(L.sticky('Note - Pipeline', [-1260, -80], [
    '## Pipeline',
    'Webhook → validate → Yahoo OHLCV (daily 1y + 15m 5d) →',
    '**deterministic indicator & SMC engine** (swings, body-close BOS/CHoCH,',
    'liquidity pools, FVGs, premium/discount, S/R zones, EMA/RSI/MACD/VWAP/ATR)',
    '→ Google News RSS → 4 sequential AI agents →',
    'structured JSON report.',
    '',
    'Agents classify and plan; **they never invent price levels** —',
    'every level is computed upstream.',
  ].join('\n'), 400, 260, 5));

  nodes.push(L.sticky('Note - Agents', [-260, -80], [
    '## The four agents',
    '1. **SMC Structure Analyst** — bias, structure map, liquidity map, zone grades (course modules 1-4)',
    '2. **News & Context Analyst** — OODA Observe/Orient, catalysts, priced-in check, sector playbook',
    '3. **Trade Plan Strategist** — tests all six Module-6 entry models; "stand aside" is a valid output',
    '4. **Risk Manager** — Module 7 audit with veto; recomputes sizing math',
  ].join('\n'), 420, 240, 6));

  // ------------------------------------------------------------------ flow --
  nodes.push(L.webhook('Webhook - Analyze Stock', [-1680, 340], 'analyze-stock'));
  nodes.push(L.code('Normalize Input', [-1460, 340], node('wf1_normalize_input')));
  nodes.push(L.ifBoolean('Input Valid?', [-1240, 340], '={{ $json.valid }}'));
  nodes.push(L.respond('Respond - Bad Request', [-1020, 560],
    "={{ JSON.stringify({ status: 'error', error: $json.error }) }}", 400));

  nodes.push(L.http('Fetch Daily OHLCV', [-1020, 240], {
    url: "=https://query1.finance.yahoo.com/v8/finance/chart/{{ encodeURIComponent($json.yahooSymbol) }}",
    query: [['range', '1y'], ['interval', '1d']],
  }));
  nodes.push(L.http('Fetch Intraday 15m', [-800, 240], {
    url: "=https://query1.finance.yahoo.com/v8/finance/chart/{{ encodeURIComponent($('Normalize Input').first().json.yahooSymbol) }}",
    query: [['range', '5d'], ['interval', '15m']],
  }));
  nodes.push(L.code('Compute Indicators & SMC', [-580, 240], node('wf1_compute_indicators')));
  nodes.push(L.ifBoolean('Data Valid?', [-360, 240], '={{ $json.valid }}'));
  nodes.push(L.respond('Respond - Data Error', [-140, 460],
    "={{ JSON.stringify({ status: 'error', error: $json.error }) }}", 502));

  nodes.push(L.http('Fetch News RSS', [-140, 140], {
    url: "=https://news.google.com/rss/search?q={{ encodeURIComponent($('Normalize Input').first().json.newsQuery) }}&hl=en-IN&gl=IN&ceid=IN:en",
    responseFormat: 'text',
  }));
  nodes.push(L.code('Parse News RSS', [80, 140], node('parse_news_rss')));

  // ---------------------------------------------------------------- agents --
  nodes.push(L.agent('SMC Structure Analyst', [300, 140], prompt('smc_structure_analyst'),
    "=Instrument: {{ $('Normalize Input').first().json.symbol }} ({{ $('Normalize Input').first().json.exchange }})\n\nComputed market data (all valid price levels are in here):\n{{ JSON.stringify($('Compute Indicators & SMC').first().json) }}"));
  nodes.push(L.gemini('Gemini - Structure Model', [300, 360], 0.2));

  nodes.push(L.agent('News & Context Analyst', [560, 140], prompt('news_context_analyst'),
    "=Instrument: {{ $('Normalize Input').first().json.symbol }} ({{ $('Normalize Input').first().json.exchange }})\n\nMarket snapshot:\n{{ JSON.stringify($('Compute Indicators & SMC').first().json.quote) }}\n\nInstrument meta:\n{{ JSON.stringify($('Compute Indicators & SMC').first().json.instrument) }}\n\nRecent headlines (unverified):\n{{ JSON.stringify($('Parse News RSS').first().json) }}"));
  nodes.push(L.gemini('Gemini - Context Model', [560, 360], 0.2));

  nodes.push(L.agent('Trade Plan Strategist', [820, 140], prompt('trade_plan_strategist'),
    "=Instrument: {{ $('Normalize Input').first().json.symbol }} ({{ $('Normalize Input').first().json.exchange }})\nCaller risk inputs: capital INR {{ $('Normalize Input').first().json.capital }}, risk {{ $('Normalize Input').first().json.riskPercent }}% (risk amount INR {{ $('Normalize Input').first().json.riskAmount }})\n\nComputed market data (the ONLY source of valid price levels):\n{{ JSON.stringify($('Compute Indicators & SMC').first().json) }}\n\nAgent 1 — structural read:\n{{ $('SMC Structure Analyst').first().json.output }}\n\nAgent 2 — news & context read:\n{{ $('News & Context Analyst').first().json.output }}"));
  nodes.push(L.gemini('Gemini - Strategist Model', [820, 360], 0.2));

  nodes.push(L.agent('Risk Manager Audit', [1080, 140], prompt('risk_manager'),
    "=Caller risk inputs: capital INR {{ $('Normalize Input').first().json.capital }}, risk {{ $('Normalize Input').first().json.riskPercent }}%, risk amount INR {{ $('Normalize Input').first().json.riskAmount }}\n\nStrategist output to audit:\n{{ $('Trade Plan Strategist').first().json.output }}\n\nComputed technicals it was based on (level provenance + ATR):\n{{ JSON.stringify($('Compute Indicators & SMC').first().json.quote) }}\n{{ JSON.stringify($('Compute Indicators & SMC').first().json.daily) }}\n\nStructural read (for 5.3 alignment check):\n{{ $('SMC Structure Analyst').first().json.output }}"));
  nodes.push(L.gemini('Gemini - Risk Model', [1080, 360], 0.1));

  nodes.push(L.code('Assemble Report', [1340, 140], node('wf1_assemble_report')));
  nodes.push(L.respond('Respond - Report', [1560, 140], '={{ JSON.stringify($json, null, 2) }}'));

  // ----------------------------------------------------------- connections --
  L.connectMain(connections, 'Webhook - Analyze Stock', 'Normalize Input');
  L.connectMain(connections, 'Normalize Input', 'Input Valid?');
  L.connectMain(connections, 'Input Valid?', 'Fetch Daily OHLCV', 0);
  L.connectMain(connections, 'Input Valid?', 'Respond - Bad Request', 1);
  L.connectMain(connections, 'Fetch Daily OHLCV', 'Fetch Intraday 15m');
  L.connectMain(connections, 'Fetch Intraday 15m', 'Compute Indicators & SMC');
  L.connectMain(connections, 'Compute Indicators & SMC', 'Data Valid?');
  L.connectMain(connections, 'Data Valid?', 'Fetch News RSS', 0);
  L.connectMain(connections, 'Data Valid?', 'Respond - Data Error', 1);
  L.connectMain(connections, 'Fetch News RSS', 'Parse News RSS');
  L.connectMain(connections, 'Parse News RSS', 'SMC Structure Analyst');
  L.connectMain(connections, 'SMC Structure Analyst', 'News & Context Analyst');
  L.connectMain(connections, 'News & Context Analyst', 'Trade Plan Strategist');
  L.connectMain(connections, 'Trade Plan Strategist', 'Risk Manager Audit');
  L.connectMain(connections, 'Risk Manager Audit', 'Assemble Report');
  L.connectMain(connections, 'Assemble Report', 'Respond - Report');
  L.connectModel(connections, 'Gemini - Structure Model', 'SMC Structure Analyst');
  L.connectModel(connections, 'Gemini - Context Model', 'News & Context Analyst');
  L.connectModel(connections, 'Gemini - Strategist Model', 'Trade Plan Strategist');
  L.connectModel(connections, 'Gemini - Risk Model', 'Risk Manager Audit');

  return {
    filename: '01-stock-analysis-agent.json',
    name: '01 — AI Stock Analysis Agent (NSE/BSE, SMC + OODA)',
    nodes, connections,
  };
};
