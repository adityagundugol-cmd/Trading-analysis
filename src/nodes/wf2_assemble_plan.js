// n8n shim: assemble the straddle day-plan response.
// Pulls: 'Compute Straddle Plan', 'Straddle Risk Officer'
// @include core/report_core.js

const officerOut = (() => {
  try {
    const out = $('Straddle Risk Officer').first().json.output;
    return typeof out === 'string' ? out.trim() : JSON.stringify(out);
  } catch (e) { return null; }
})();

return [{
  json: buildStraddleReport({
    plan: $('Compute Straddle Plan').first().json,
    officerText: officerOut,
  }),
}];
