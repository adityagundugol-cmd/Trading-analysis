'use strict';
const D = require('./lib');

module.exports = function build({ difyNode, prompt, sparkUrl }) {
  const X = (i) => 30 + i * 300;

  const nodes = [
    D.startNode('start3', [X(0), 260], []),

    D.httpNode('httpspark3', [X(1), 260], 'Fetch Global Snapshot', {
      url: sparkUrl,
      timeoutRead: 30,
    }),

    D.codeNode('agg3', [X(2), 260], 'Aggregate Global Data', difyNode('wf3_aggregate'), {
      spark_body: ['httpspark3', 'body'],
    }, { global_json: 'string' }),

    D.httpNode('httpnews3', [X(3), 260], 'Fetch News RSS', {
      url: 'https://news.google.com/rss/search?q=Nifty%20OR%20Sensex%20OR%20RBI%20OR%20%22FII%22%20OR%20%22GIFT%20Nifty%22&hl=en-IN&gl=IN&ceid=IN:en',
    }),
    D.codeNode('news3', [X(4), 260], 'Parse News RSS', difyNode('parse_news'), {
      body: ['httpnews3', 'body'],
    }, { news_json: 'string' }),

    D.llmNode('llmbrief3', [X(5), 260], 'Pre-Market OODA Analyst', prompt('premarket_ooda_analyst'),
      'Produce the pre-market OODA brief from these observations.\n\nGlobal & India market snapshot:\n{{#agg3.global_json#}}\n\nIndia market headlines (unverified):\n{{#news3.news_json#}}', 0.2),

    D.codeNode('asm3', [X(6), 260], 'Assemble Brief', difyNode('wf3_assemble'), {
      global_json: ['agg3', 'global_json'],
      news_json: ['news3', 'news_json'],
      brief_text: ['llmbrief3', 'text'],
    }, { report_json: 'string' }),

    D.endNode('endok3', [X(7), 260], 'End - Brief', [
      ['report', ['asm3', 'report_json']],
    ]),
  ];

  const edges = D.buildEdges(nodes, [
    ['start3', 'httpspark3'],
    ['httpspark3', 'agg3'],
    ['agg3', 'httpnews3'],
    ['httpnews3', 'news3'],
    ['news3', 'llmbrief3'],
    ['llmbrief3', 'asm3'],
    ['asm3', 'endok3'],
  ]);

  return {
    filename: '03-premarket-ooda-brief.yml',
    doc: D.appShell({
      name: '03 — Pre-Market OODA Brief (global scan)',
      description: 'Pre-market Observe/Orient brief for the Indian session: 18-instrument global scan (US/Asia/Europe/commodities/USD-INR/India VIX) + India news, no trade calls by design. Dify has no cron trigger — schedule an external caller to hit this workflow’s run API at 08:30 IST.',
      icon: '🌅',
      graph: { nodes, edges },
    }),
  };
};
