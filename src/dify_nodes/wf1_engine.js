// Dify Code node (JavaScript): run the shared indicator & SMC engine on the
// raw HTTP bodies fetched from Yahoo Finance.
// @include core/chart_core.js
// @include core/market_core.js

function main({ cfg_json, daily_body, intraday_body }) {
  const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const cfg = parse(cfg_json) || {};
  const summary = computeMarketSummary(cfg, parse(daily_body), parse(intraday_body), Date.now());
  return {
    status: summary.valid ? 'ok' : 'error',
    error: summary.valid ? '' : summary.error,
    summary_json: JSON.stringify(summary),
    quote_json: JSON.stringify(summary.quote || {}),
    daily_json: JSON.stringify(summary.daily || {}),
    instrument_json: JSON.stringify(summary.instrument || {}),
  };
}
