// Dify Code node (JavaScript): assemble the straddle day-plan response.
// @include core/report_core.js

function main({ plan_json, officer_text }) {
  const parse = (s, fallback) => { try { return JSON.parse(s); } catch (e) { return fallback; } };
  const report = buildStraddleReport({ plan: parse(plan_json, {}), officerText: officer_text });
  return {
    report_json: JSON.stringify(report, null, 2),
    verdict: String(report.final_verdict || ''),
  };
}
