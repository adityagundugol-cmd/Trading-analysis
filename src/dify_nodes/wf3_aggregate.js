// Dify Code node (JavaScript): fold the multi-symbol Yahoo spark response
// into the grouped Market Observation dataset. Accepts both spark shapes:
//   A) { spark: { result: [ { symbol, response: [chart-like] } ] } }
//   B) { "<SYMBOL>": { timestamp[], close[], previousClose, ... }, ... }
// @include core/global_core.js

function main({ spark_body }) {
  const bySym = {};
  try {
    const d = JSON.parse(spark_body);
    if (d && d.spark && Array.isArray(d.spark.result)) {
      for (const item of d.spark.result) {
        if (item && item.symbol) bySym[item.symbol] = (item.response && item.response[0]) || null;
      }
    } else if (d && typeof d === 'object') {
      for (const [sym, v] of Object.entries(d)) {
        if (v && Array.isArray(v.close)) {
          bySym[sym] = {
            meta: {
              regularMarketPrice: v.close.length ? v.close[v.close.length - 1] : null,
              chartPreviousClose: v.chartPreviousClose != null ? v.chartPreviousClose : (v.previousClose != null ? v.previousClose : null),
            },
            timestamp: v.timestamp || [],
            indicators: { quote: [{ close: v.close }] },
          };
        }
      }
    }
  } catch (e) { /* leave empty -> all rows unavailable */ }

  const rows = GLOBAL_TICKERS.map((t) => extractGlobalRow(t, bySym[t.ticker] || null));
  const out = groupGlobalRows(rows);
  out.source = 'api';
  return { global_json: JSON.stringify(out) };
}
