// ============================================================================
// SHARED: global pre-market scan — instrument table + row extraction +
// grouping. Platform shims supply chart-like results per ticker:
//   { meta?, timestamp[], indicators: { quote: [{ close[] }] } }
// ============================================================================

var GLOBAL_TICKERS = [
  { ticker: '^GSPC', label: 'S&P 500', group: 'us' },
  { ticker: '^DJI', label: 'Dow Jones', group: 'us' },
  { ticker: '^IXIC', label: 'Nasdaq Composite', group: 'us' },
  { ticker: '^N225', label: 'Nikkei 225', group: 'asia' },
  { ticker: '^HSI', label: 'Hang Seng', group: 'asia' },
  { ticker: '000001.SS', label: 'Shanghai Composite', group: 'asia' },
  { ticker: '^KS11', label: 'Kospi', group: 'asia' },
  { ticker: '^FTSE', label: 'FTSE 100', group: 'europe' },
  { ticker: '^GDAXI', label: 'DAX', group: 'europe' },
  { ticker: 'BZ=F', label: 'Brent Crude', group: 'commodities' },
  { ticker: 'GC=F', label: 'Gold', group: 'commodities' },
  { ticker: 'INR=X', label: 'USD-INR', group: 'currency' },
  { ticker: 'DX-Y.NYB', label: 'Dollar Index (DXY)', group: 'currency' },
  { ticker: '^TNX', label: 'US 10Y Yield', group: 'rates' },
  { ticker: 'BTC-USD', label: 'Bitcoin (risk proxy)', group: 'crypto' },
  { ticker: '^NSEI', label: 'NIFTY 50', group: 'india' },
  { ticker: '^NSEBANK', label: 'BANK NIFTY', group: 'india' },
  { ticker: '^INDIAVIX', label: 'India VIX', group: 'india' },
];

function extractGlobalRow(t, chartResult) {
  const round2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
  let row = { label: t.label, ticker: t.ticker, group: t.group, ok: false };
  try {
    const r = chartResult;
    const q = r && r.indicators && r.indicators.quote && r.indicators.quote[0];
    if (r && q && Array.isArray(r.timestamp)) {
      const closes = [];
      for (let j = 0; j < r.timestamp.length; j++) if (q.close[j] != null) closes.push(q.close[j]);
      const meta = r.meta || {};
      const last = meta.regularMarketPrice != null ? meta.regularMarketPrice : closes[closes.length - 1];
      const prev = meta.chartPreviousClose != null ? meta.chartPreviousClose
        : (meta.previousClose != null ? meta.previousClose : closes[closes.length - 2]);
      if (last != null && prev != null) {
        row = {
          ...row,
          ok: true,
          last: round2(last),
          prevClose: round2(prev),
          changePct: round2(((last - prev) / prev) * 100),
          fiveDayPct: closes.length >= 5 ? round2(((last - closes[closes.length - 5]) / closes[closes.length - 5]) * 100) : null,
        };
      }
    }
  } catch (e) { /* leave ok:false */ }
  return row;
}

function groupGlobalRows(rows) {
  const groups = {};
  for (const row of rows) {
    if (!groups[row.group]) groups[row.group] = [];
    groups[row.group].push(row);
  }
  const failed = rows.filter((r) => !r.ok).map((r) => r.label);
  return {
    observedAt: new Date().toISOString(),
    markets: groups,
    unavailable: failed,
    note: failed.length ? `Feeds unavailable for: ${failed.join(', ')}. The brief must flag these as observation gaps, not guess them.` : 'All feeds returned data.',
  };
}
