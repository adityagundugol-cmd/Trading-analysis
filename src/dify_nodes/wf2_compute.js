// Dify Code node (JavaScript): run the shared straddle plan engine on the
// raw HTTP bodies (NSE chain body may be an error page — handled).
// @include core/chart_core.js
// @include core/straddle_compute_core.js

function main({ cfg_json, spot_body, vix_body, chain_body }) {
  const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const out = computeStraddlePlan(parse(cfg_json) || {}, parse(spot_body), parse(vix_body), parse(chain_body), Date.now());
  return {
    status: out.valid ? 'ok' : 'error',
    error: out.valid ? '' : out.error,
    plan_json: JSON.stringify(out),
  };
}
