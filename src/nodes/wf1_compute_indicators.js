// n8n shim: run the shared indicator & SMC engine on the fetched charts.
// Inputs (by node name): 'Fetch Daily OHLCV', 'Fetch Intraday 15m',
//                        'Normalize Input'
// @include core/chart_core.js
// @include core/market_core.js

const cfg = $('Normalize Input').first().json;
const dailyResp = $('Fetch Daily OHLCV').first().json;
const intraResp = $('Fetch Intraday 15m').first().json;

return [{ json: computeMarketSummary(cfg, dailyResp, intraResp, Date.now()) }];
