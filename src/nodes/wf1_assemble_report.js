// n8n shim: assemble the final structured report from every upstream stage.
// Pulls: 'Normalize Input', 'Compute Indicators & SMC', 'Parse News RSS',
//        'SMC Structure Analyst', 'News & Context Analyst',
//        'Trade Plan Strategist', 'Risk Manager Audit'
// @include core/report_core.js

function agentOutput(nodeName) {
  try {
    const out = $(nodeName).first().json.output;
    return typeof out === 'string' ? out.trim() : JSON.stringify(out);
  } catch (e) {
    return null;
  }
}

const newsData = (() => { try { return $('Parse News RSS').first().json; } catch (e) { return { newsAvailable: false, news: [] }; } })();

return [{
  json: buildStockReport({
    input: $('Normalize Input').first().json,
    market: $('Compute Indicators & SMC').first().json,
    newsData,
    agentTexts: {
      structure: agentOutput('SMC Structure Analyst'),
      context: agentOutput('News & Context Analyst'),
      plan: agentOutput('Trade Plan Strategist'),
      audit: agentOutput('Risk Manager Audit'),
    },
  }),
}];
