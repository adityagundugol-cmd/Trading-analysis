// n8n shim: fold the per-ticker Yahoo responses into one dataset.
// Pairs $input items 1:1 with 'Build Ticker List' items by index.
// @include core/global_core.js

const tickers = $('Build Ticker List').all();
const responses = $input.all();

const rows = [];
for (let i = 0; i < tickers.length; i++) {
  const t = tickers[i].json;
  const resp = responses[i] ? responses[i].json : null;
  const chartResult = resp && resp.chart && resp.chart.result && resp.chart.result[0];
  rows.push(extractGlobalRow(t, chartResult || null));
}

const out = groupGlobalRows(rows);
out.source = tickers.length ? tickers[0].json.source : 'unknown';

return [{ json: out }];
