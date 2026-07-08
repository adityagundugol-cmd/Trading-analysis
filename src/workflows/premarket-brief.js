'use strict';
const L = require('./lib');

module.exports = function build({ node, prompt }) {
  const nodes = [];
  const connections = {};

  nodes.push(L.sticky('Note - Setup', [-1500, -120], [
    '## 03 — Pre-Market OODA Brief',
    '',
    'Runs automatically **08:30 IST, Mon-Fri** (cron `0 3 * * 1-5` UTC)',
    'and on demand via `POST /webhook/premarket-brief` (empty body OK).',
    '',
    'Observe: US close, Asia, Europe, Brent, Gold, USD-INR, DXY,',
    'US 10Y, Bitcoin, NIFTY/BANKNIFTY, India VIX + India news RSS.',
    'Orient: risk tone, sector tilts, event flags, thesis falsifiers.',
    '',
    '**No trade calls by design** — Decide/Act happen per-instrument',
    'in workflow 01.',
    '',
    'Scheduled runs end at the NoOp node: replace it with a Telegram /',
    'Slack / Gmail node to deliver the brief every morning.',
    'Set the Gemini credential on the model node.',
  ].join('\n'), 440, 360, 4));

  nodes.push(L.scheduleTrigger('Schedule 8:30 IST', [-1460, 220], '0 3 * * 1-5'));
  nodes.push(L.code('Source - Schedule', [-1240, 220], node('wf3_source_schedule')));
  nodes.push(L.webhook('Webhook - Run Brief', [-1460, 420], 'premarket-brief'));
  nodes.push(L.code('Source - Webhook', [-1240, 420], node('wf3_source_webhook')));

  nodes.push(L.code('Build Ticker List', [-1020, 320], node('wf3_build_tickers')));
  nodes.push(L.http('Fetch Global Snapshot', [-800, 320], {
    url: '=https://query1.finance.yahoo.com/v8/finance/chart/{{ encodeURIComponent($json.ticker) }}',
    query: [['range', '5d'], ['interval', '1d']],
  }));
  nodes.push(L.code('Aggregate Global Data', [-580, 320], node('wf3_aggregate_global')));

  nodes.push(L.http('Fetch News RSS', [-360, 320], {
    url: 'https://news.google.com/rss/search?q=Nifty%20OR%20Sensex%20OR%20RBI%20OR%20%22FII%22%20OR%20%22GIFT%20Nifty%22&hl=en-IN&gl=IN&ceid=IN:en',
    responseFormat: 'text',
  }));
  nodes.push(L.code('Parse News RSS', [-140, 320], node('parse_news_rss')));

  nodes.push(L.agent('Pre-Market OODA Analyst', [80, 320], prompt('premarket_ooda_analyst'),
    "=Produce the pre-market OODA brief from these observations.\n\nGlobal & India market snapshot:\n{{ JSON.stringify($('Aggregate Global Data').first().json) }}\n\nIndia market headlines (unverified):\n{{ JSON.stringify($('Parse News RSS').first().json) }}"));
  nodes.push(L.gemini('Gemini - Brief Model', [80, 540], 0.2));

  nodes.push(L.code('Assemble Brief', [340, 320], node('wf3_assemble_brief')));
  nodes.push(L.ifEquals('Webhook Source?', [560, 320], '={{ $json.source }}', 'webhook'));
  nodes.push(L.respond('Respond - Brief', [780, 220], '={{ JSON.stringify($json, null, 2) }}'));
  nodes.push(L.noOp('End - Scheduled Run', [780, 420]));

  L.connectMain(connections, 'Schedule 8:30 IST', 'Source - Schedule');
  L.connectMain(connections, 'Source - Schedule', 'Build Ticker List');
  L.connectMain(connections, 'Webhook - Run Brief', 'Source - Webhook');
  L.connectMain(connections, 'Source - Webhook', 'Build Ticker List');
  L.connectMain(connections, 'Build Ticker List', 'Fetch Global Snapshot');
  L.connectMain(connections, 'Fetch Global Snapshot', 'Aggregate Global Data');
  L.connectMain(connections, 'Aggregate Global Data', 'Fetch News RSS');
  L.connectMain(connections, 'Fetch News RSS', 'Parse News RSS');
  L.connectMain(connections, 'Parse News RSS', 'Pre-Market OODA Analyst');
  L.connectMain(connections, 'Pre-Market OODA Analyst', 'Assemble Brief');
  L.connectMain(connections, 'Assemble Brief', 'Webhook Source?');
  L.connectMain(connections, 'Webhook Source?', 'Respond - Brief', 0);
  L.connectMain(connections, 'Webhook Source?', 'End - Scheduled Run', 1);
  L.connectModel(connections, 'Gemini - Brief Model', 'Pre-Market OODA Analyst');

  return {
    filename: '03-premarket-ooda-brief.json',
    name: '03 — Pre-Market OODA Brief (global scan, scheduled)',
    nodes, connections,
  };
};
