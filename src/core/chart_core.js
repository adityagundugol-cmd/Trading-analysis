// ============================================================================
// SHARED: Yahoo chart parsing + rounding helpers.
// Function declarations (not const) so concatenated payloads tolerate
// accidental double-inclusion without SyntaxError.
// ============================================================================

function r2(x) { return (x === null || x === undefined || !Number.isFinite(x)) ? null : Math.round(x * 100) / 100; }
function r4(x) { return (x === null || x === undefined || !Number.isFinite(x)) ? null : Math.round(x * 10000) / 10000; }
function istDate(t, off) { return new Date((t + off) * 1000).toISOString().slice(0, 10); }

function parseChart(resp) {
  try {
    const r = resp && resp.chart && resp.chart.result && resp.chart.result[0];
    if (!r || !Array.isArray(r.timestamp)) return null;
    const q = r.indicators && r.indicators.quote && r.indicators.quote[0];
    if (!q) return null;
    const bars = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
      if (o == null || h == null || l == null || c == null) continue;
      bars.push({ t: r.timestamp[i], o, h, l, c, v: q.volume && q.volume[i] != null ? q.volume[i] : 0 });
    }
    return bars.length ? { meta: r.meta || {}, bars } : null;
  } catch (e) {
    return null;
  }
}
