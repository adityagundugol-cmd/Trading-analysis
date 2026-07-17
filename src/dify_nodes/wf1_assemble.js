// Dify Code node (JavaScript): assemble the final structured report.
// @include core/report_core.js

function main({ cfg_json, summary_json, news_json, structure_text, context_text, plan_text, audit_text }) {
  const parse = (s, fallback) => { try { return JSON.parse(s); } catch (e) { return fallback; } };
  const report = buildStockReport({
    input: parse(cfg_json, {}),
    market: parse(summary_json, {}),
    newsData: parse(news_json, { news: [] }),
    agentTexts: {
      structure: structure_text,
      context: context_text,
      plan: plan_text,
      audit: audit_text,
    },
  });
  return {
    report_json: JSON.stringify(report, null, 2),
    verdict: String(report.final_verdict || ''),
  };
}
