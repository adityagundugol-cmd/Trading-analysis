// Fold the per-ticker Yahoo responses into one Market Observation dataset.
// Pairs $input items 1:1 with 'Build Ticker List' items by index.

const tickers = $('Build Ticker List').all();
const responses = $input.all();
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

const rows = [];
for (let i = 0; i < tickers.length; i++) {
  const t = tickers[i].json;
  const resp = responses[i] ? responses[i].json : null;
  let row = { label: t.label, ticker: t.ticker, group: t.group, ok: false };
  try {
    const r = resp && resp.chart && resp.chart.result && resp.chart.result[0];
    const q = r && r.indicators && r.indicators.quote && r.indicators.quote[0];
    if (r && q) {
      const closes = [];
      for (let j = 0; j < r.timestamp.length; j++) if (q.close[j] != null) closes.push(q.close[j]);
      const last = r.meta && r.meta.regularMarketPrice != null ? r.meta.regularMarketPrice : closes[closes.length - 1];
      const prev = r.meta && r.meta.chartPreviousClose != null ? r.meta.chartPreviousClose : closes[closes.length - 2];
      if (last != null && prev != null) {
        row = {
          ...row,
          ok: true,
          last: r2(last),
          prevClose: r2(prev),
          changePct: r2(((last - prev) / prev) * 100),
          fiveDayPct: closes.length >= 5 ? r2(((last - closes[closes.length - 5]) / closes[closes.length - 5]) * 100) : null,
        };
      }
    }
  } catch (e) { /* leave ok:false */ }
  rows.push(row);
}

const groups = {};
for (const row of rows) {
  if (!groups[row.group]) groups[row.group] = [];
  groups[row.group].push(row);
}

const failed = rows.filter((r) => !r.ok).map((r) => r.label);
const source = tickers.length ? tickers[0].json.source : 'unknown';

return [{
  json: {
    source,
    observedAt: new Date().toISOString(),
    markets: groups,
    unavailable: failed,
    note: failed.length ? `Feeds unavailable for: ${failed.join(', ')}. The brief must flag these as observation gaps, not guess them.` : 'All feeds returned data.',
  },
}];
