// n8n shim: run the shared straddle plan engine.
// Pulls: 'Normalize Straddle Input', 'Fetch Index Spot', 'Fetch India VIX',
//        'Fetch NSE Option Chain'
// @include core/chart_core.js
// @include core/straddle_compute_core.js

return [{
  json: computeStraddlePlan(
    $('Normalize Straddle Input').first().json,
    $('Fetch Index Spot').first().json,
    $('Fetch India VIX').first().json,
    $('Fetch NSE Option Chain').first().json,
    Date.now()
  ),
}];
