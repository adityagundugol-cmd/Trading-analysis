// ============================================================================
// INDICATOR & SMC STRUCTURE ENGINE
// Deterministic computation layer: everything the AI agents reason about is
// computed here from raw Yahoo Finance OHLCV so the agents never invent
// price levels. Course conventions implemented:
//   - 3-candle swing points (1.2), 5-candle "major" swings for dealing range
//   - body-close BOS / CHoCH structure walk (1.4, 1.5)
//   - equal highs/lows liquidity pools (2.3)
//   - fair value gaps + mitigation state (3.3)
//   - dealing range, equilibrium, premium/discount, fib pocket (4.1-4.3)
//   - S/R zones from swing clustering, zones-not-lines
// Inputs (by node name): 'Fetch Daily OHLCV', 'Fetch Intraday 15m',
//                        'Normalize Input'
// ============================================================================

const cfg = $('Normalize Input').first().json;
const dailyResp = $('Fetch Daily OHLCV').first().json;
const intraResp = $('Fetch Intraday 15m').first().json;

// ---------------------------------------------------------------- helpers --
const r2 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r4 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);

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

function emaArray(values, period) {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  const out = new Array(values.length).fill(null);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  seed /= period;
  out[period - 1] = seed;
  for (let i = period; i < values.length; i++) out[i] = (values[i] - out[i - 1]) * k + out[i - 1];
  return out;
}
const emaLast = (values, period) => { const a = emaArray(values, period); return a.length ? a[a.length - 1] : null; };

function rsiWilder(values, period) {
  if (values.length < period + 1) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
  }
  if (loss === 0) return 100;
  return 100 - 100 / (1 + gain / loss);
}

function atrWilder(bars, period) {
  if (bars.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1];
    trs.push(Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c)));
  }
  let atr = 0;
  for (let i = 0; i < period; i++) atr += trs[i];
  atr /= period;
  for (let i = period; i < trs.length; i++) atr = (atr * (period - 1) + trs[i]) / period;
  return atr;
}

function macdCalc(values) {
  if (values.length < 35) return null;
  const e12 = emaArray(values, 12), e26 = emaArray(values, 26);
  const macdSeries = [];
  for (let i = 25; i < values.length; i++) macdSeries.push(e12[i] - e26[i]);
  const sig = emaArray(macdSeries, 9);
  const m = macdSeries[macdSeries.length - 1];
  const s = sig.length ? sig[sig.length - 1] : null;
  if (s === null) return null;
  return { macd: m, signal: s, hist: m - s, state: m > s ? 'bullish-cross-held' : 'bearish-cross-held' };
}

// Swing points, k=1 => 3-candle rule (1.2); k=2 => stricter 5-candle filter.
function swingPoints(bars, k) {
  const highs = [], lows = [];
  for (let i = k; i < bars.length - k; i++) {
    let isH = true, isL = true;
    for (let j = 1; j <= k; j++) {
      if (!(bars[i].h > bars[i - j].h && bars[i].h > bars[i + j].h)) isH = false;
      if (!(bars[i].l < bars[i - j].l && bars[i].l < bars[i + j].l)) isL = false;
    }
    if (isH) highs.push({ i, t: bars[i].t, price: bars[i].h });
    if (isL) lows.push({ i, t: bars[i].t, price: bars[i].l });
  }
  return { highs, lows };
}

// Body-close structure walk (1.4/1.5): BOS = body close with trend beyond the
// last confirmed swing; CHoCH = first body close against the trend beyond the
// last confirmed opposite swing. Wick-throughs that close back inside are NOT
// breaks (they are sweeps) because only closes are compared.
function structureWalk(bars, sw) {
  const events = [];
  let lastHigh = null, lastLow = null, trend = 'none';
  const highIdx = new Map(sw.highs.map((s) => [s.i, s]));
  const lowIdx = new Map(sw.lows.map((s) => [s.i, s]));
  // a swing at index i is only confirmed k bars later; with k=1 confirmation is i+1
  for (let i = 0; i < bars.length; i++) {
    if (highIdx.has(i - 1)) lastHigh = highIdx.get(i - 1);
    if (lowIdx.has(i - 1)) lastLow = lowIdx.get(i - 1);
    const close = bars[i].c;
    if (lastHigh && close > lastHigh.price) {
      const type = trend === 'down' ? 'CHoCH-bullish' : 'BOS-bullish';
      events.push({ type, level: lastHigh.price, i, t: bars[i].t });
      trend = 'up';
      lastHigh = null; // wait for a fresh swing high to form
    } else if (lastLow && close < lastLow.price) {
      const type = trend === 'up' ? 'CHoCH-bearish' : 'BOS-bearish';
      events.push({ type, level: lastLow.price, i, t: bars[i].t });
      trend = 'down';
      lastLow = null;
    }
  }
  return { events, trend, protectedHigh: lastHigh ? lastHigh.price : null, protectedLow: lastLow ? lastLow.price : null };
}

function regimeFromSwings(sw) {
  const hs = sw.highs.slice(-3), ls = sw.lows.slice(-3);
  if (hs.length < 2 || ls.length < 2) return 'insufficient-data';
  const hh = hs[hs.length - 1].price > hs[hs.length - 2].price;
  const hl = ls[ls.length - 1].price > ls[ls.length - 2].price;
  if (hh && hl) return 'uptrend (HH+HL)';
  if (!hh && !hl) return 'downtrend (LH+LL)';
  return 'range / transitional';
}

// Equal highs/lows: resting liquidity pools (2.3).
function equalLevels(points, tolPct, kind) {
  const out = [];
  const sorted = [...points].sort((a, b) => a.price - b.price);
  let cluster = [];
  const flush = () => {
    if (cluster.length >= 2) {
      const avg = cluster.reduce((s, p) => s + p.price, 0) / cluster.length;
      out.push({ kind, price: r2(avg), touches: cluster.length });
    }
    cluster = [];
  };
  for (const p of sorted) {
    if (!cluster.length || (p.price - cluster[0].price) / cluster[0].price <= tolPct / 100) cluster.push(p);
    else { flush(); cluster = [p]; }
  }
  flush();
  return out;
}

// Fair value gaps (3.3) with mitigation state.
function findFvgs(bars, lookback, refPrice, maxDistPct) {
  const out = [];
  const start = Math.max(2, bars.length - lookback);
  for (let i = start; i < bars.length; i++) {
    const c1 = bars[i - 2], c3 = bars[i];
    let gap = null;
    if (c3.l > c1.h) gap = { dir: 'bullish', top: c3.l, bottom: c1.h };
    else if (c3.h < c1.l) gap = { dir: 'bearish', top: c1.l, bottom: c3.h };
    if (!gap) continue;
    let filled = false, touched = false;
    for (let j = i + 1; j < bars.length; j++) {
      if (gap.dir === 'bullish') {
        if (bars[j].l <= gap.top) touched = true;
        if (bars[j].l <= gap.bottom) { filled = true; break; }
      } else {
        if (bars[j].h >= gap.bottom) touched = true;
        if (bars[j].h >= gap.top) { filled = true; break; }
      }
    }
    if (filled) continue; // fully mitigated: dead as fresh POI (3.4)
    const mid = (gap.top + gap.bottom) / 2;
    if (Math.abs(mid - refPrice) / refPrice * 100 > maxDistPct) continue;
    out.push({ dir: gap.dir, top: r2(gap.top), bottom: r2(gap.bottom), state: touched ? 'partially-mitigated' : 'unmitigated', t: bars[i].t });
  }
  return out.slice(-6);
}

// Dealing range (4.1): anchored on the most recent 5-candle major swings and
// extended to the live extreme of the current leg, so a fresh breakout reads
// as extreme premium/discount instead of "outside the range".
function dealingRange(bars, price) {
  const sw = swingPoints(bars, 2);
  if (!sw.highs.length || !sw.lows.length) return null;
  const h = sw.highs[sw.highs.length - 1], l = sw.lows[sw.lows.length - 1];
  let hi = h.price, hiIdx = h.i, lo = l.price, loIdx = l.i;
  for (let i = Math.min(h.i, l.i); i < bars.length; i++) {
    if (bars[i].h > hi) { hi = bars[i].h; hiIdx = i; }
    if (bars[i].l < lo) { lo = bars[i].l; loIdx = i; }
  }
  if (hi <= lo) return null;
  const eq = (hi + lo) / 2;
  const pos = Math.max(0, Math.min(1, (price - lo) / (hi - lo)));
  const legUp = loIdx < hiIdx; // range extreme made last = impulse direction
  const fib = (p) => (legUp ? hi - (hi - lo) * p : lo + (hi - lo) * p);
  return {
    rangeHigh: r2(hi), rangeLow: r2(lo), equilibrium: r2(eq),
    position: r4(pos), zone: pos > 0.5 ? 'premium' : 'discount',
    lastImpulse: legUp ? 'up' : 'down',
    retracements: { '38.2%': r2(fib(0.382)), '50%': r2(fib(0.5)), '61.8%': r2(fib(0.618)), '78.6%': r2(fib(0.786)) },
  };
}

// S/R zones by clustering swing prices; zones not lines.
function srZones(sw, price, tolPct) {
  const pts = [...sw.highs, ...sw.lows];
  const sorted = pts.map((p) => p.price).sort((a, b) => a - b);
  const zones = [];
  let cluster = [];
  const flush = () => {
    if (cluster.length) {
      zones.push({ low: r2(Math.min(...cluster)), high: r2(Math.max(...cluster)), touches: cluster.length });
    }
    cluster = [];
  };
  for (const p of sorted) {
    if (!cluster.length || (p - cluster[0]) / cluster[0] <= tolPct / 100) cluster.push(p);
    else { flush(); cluster = [p]; }
  }
  flush();
  const scored = zones.filter((z) => z.touches >= 2).sort((a, b) => b.touches - a.touches);
  return {
    above: scored.filter((z) => z.low > price).sort((a, b) => a.low - b.low).slice(0, 3),
    below: scored.filter((z) => z.high < price).sort((a, b) => b.high - a.high).slice(0, 3),
  };
}

const istDate = (t, off) => new Date((t + off) * 1000).toISOString().slice(0, 10);

// ------------------------------------------------------------------- main --
const daily = parseChart(dailyResp);
if (!daily || daily.bars.length < 60) {
  return [{ json: { valid: false, error: `Could not fetch usable daily OHLCV for '${cfg.yahooSymbol}' from Yahoo Finance. Check the symbol (NSE ticker without suffix, e.g. RELIANCE, or NIFTY / BANKNIFTY / SENSEX) and try again.` } }];
}
const intra = parseChart(intraResp); // optional; degrade gracefully if absent

const off = Number(daily.meta.gmtoffset) || 19800; // IST fallback
const dBars = daily.bars;
const dCloses = dBars.map((b) => b.c);
const price = daily.meta.regularMarketPrice != null ? daily.meta.regularMarketPrice : dCloses[dCloses.length - 1];
const todayKey = istDate(Math.floor(Date.now() / 1000), off);
const lastIsToday = istDate(dBars[dBars.length - 1].t, off) === todayKey;
const prevDay = dBars.length >= 2 ? (lastIsToday ? dBars[dBars.length - 2] : dBars[dBars.length - 1]) : dBars[dBars.length - 1];

const dSwings = swingPoints(dBars, 1);
const dWalk = structureWalk(dBars, dSwings);
const lastEvents = dWalk.events.slice(-3).map((e) => ({ type: e.type, level: r2(e.level), date: istDate(e.t, off) }));

const vols = dBars.map((b) => b.v).filter((v) => v > 0);
const avgVol20 = vols.length >= 20 ? vols.slice(-21, -1).reduce((s, v) => s + v, 0) / 20 : null;
const lastVol = dBars[dBars.length - 1].v;

const yearBars = dBars.slice(-250);
const hi52 = Math.max(...yearBars.map((b) => b.h));
const lo52 = Math.min(...yearBars.map((b) => b.l));

const atr14 = atrWilder(dBars, 14);
const halfBars = dBars.slice(-130);
const eqHighs = equalLevels(dSwings.highs.filter((s) => s.i >= dBars.length - 130), 0.2, 'equal-highs (BSL)');
const eqLows = equalLevels(dSwings.lows.filter((s) => s.i >= dBars.length - 130), 0.2, 'equal-lows (SSL)');

const dailyBlock = {
  regime: regimeFromSwings(dSwings),
  structureTrend: dWalk.trend,
  lastStructureEvents: lastEvents,
  protectedHigh: r2(dWalk.protectedHigh),
  protectedLow: r2(dWalk.protectedLow),
  ema20: r2(emaLast(dCloses, 20)),
  ema50: r2(emaLast(dCloses, 50)),
  rsi14: r2(rsiWilder(dCloses, 14)),
  atr14: r2(atr14),
  recentSwingHighs: dSwings.highs.slice(-4).map((s) => ({ price: r2(s.price), date: istDate(s.t, off) })),
  recentSwingLows: dSwings.lows.slice(-4).map((s) => ({ price: r2(s.price), date: istDate(s.t, off) })),
  liquidityPools: [...eqHighs, ...eqLows],
  fvgs: findFvgs(dBars, 120, price, 12),
  dealingRange: dealingRange(halfBars, price),
  srZones: srZones(dSwings, price, 0.6),
};

// ---------------------------------------------------------------- intraday --
let intraBlock = null;
let gapPct = null, openingRange = null;
if (intra && intra.bars.length >= 30) {
  const iBars = intra.bars;
  const iCloses = iBars.map((b) => b.c);
  const lastDayKey = istDate(iBars[iBars.length - 1].t, off);
  const todayBars = iBars.filter((b) => istDate(b.t, off) === lastDayKey);
  const priorBars = iBars.filter((b) => istDate(b.t, off) !== lastDayKey);

  let pv = 0, vv = 0;
  const vwapSeries = [];
  for (const b of todayBars) {
    const tp = (b.h + b.l + b.c) / 3;
    pv += tp * b.v; vv += b.v;
    vwapSeries.push(vv > 0 ? pv / vv : b.c);
  }
  const vwap = vwapSeries.length ? vwapSeries[vwapSeries.length - 1] : null;
  const vwapPrev = vwapSeries.length > 4 ? vwapSeries[vwapSeries.length - 5] : null;

  if (todayBars.length) {
    openingRange = { high: r2(todayBars[0].h), low: r2(todayBars[0].l), window: '15m' };
    const prevSessionClose = priorBars.length ? priorBars[priorBars.length - 1].c : prevDay.c;
    gapPct = ((todayBars[0].o - prevSessionClose) / prevSessionClose) * 100;
  }

  const iSwings = swingPoints(iBars, 1);
  const iWalk = structureWalk(iBars, iSwings);
  const lastPx = iCloses[iCloses.length - 1];

  intraBlock = {
    sessionDate: lastDayKey,
    regime: regimeFromSwings(iSwings),
    structureTrend: iWalk.trend,
    lastStructureEvents: iWalk.events.slice(-3).map((e) => ({ type: e.type, level: r2(e.level), date: istDate(e.t, off) })),
    ema9: r2(emaLast(iCloses, 9)),
    ema20: r2(emaLast(iCloses, 20)),
    ema50: r2(emaLast(iCloses, 50)),
    rsi14: r2(rsiWilder(iCloses, 14)),
    macd: (() => { const m = macdCalc(iCloses); return m ? { macd: r2(m.macd), signal: r2(m.signal), hist: r2(m.hist), state: m.state } : null; })(),
    vwap: r2(vwap),
    priceVsVwap: vwap ? (lastPx > vwap ? 'above' : 'below') : null,
    vwapSlope: vwap && vwapPrev ? (vwap > vwapPrev ? 'rising' : 'falling') : null,
    openingRange,
    fvgs: findFvgs(iBars, 80, lastPx, 4),
  };
}

// ------------------------------------------------------------------ output --
const stopHint = atr14 ? 1.5 * atr14 : null;
const summary = {
  valid: true,
  instrument: {
    symbol: cfg.symbol, exchange: cfg.exchange, yahooSymbol: cfg.yahooSymbol,
    name: daily.meta.longName || daily.meta.shortName || cfg.symbol,
    currency: daily.meta.currency || 'INR',
    dataNote: 'Yahoo Finance data; quotes may be delayed ~15 minutes. All levels computed, not invented.',
  },
  quote: {
    price: r2(price),
    prevClose: r2(prevDay.c),
    prevDayHigh: r2(prevDay.h),
    prevDayLow: r2(prevDay.l),
    dayChangePct: r2(((price - prevDay.c) / prevDay.c) * 100),
    gapPct: r2(gapPct),
    high52w: r2(hi52),
    low52w: r2(lo52),
    avgVolume20d: avgVol20 ? Math.round(avgVol20) : null,
    lastVolume: lastVol || null,
    volumeRatio: avgVol20 && lastVol ? r2(lastVol / avgVol20) : null,
  },
  daily: dailyBlock,
  intraday15m: intraBlock,
  risk: {
    capital: cfg.capital,
    riskPercent: cfg.riskPercent,
    riskAmountINR: cfg.riskAmount,
    atrStopHintPoints: r2(stopHint),
    sizeExampleShares: stopHint ? Math.floor(cfg.riskAmount / stopHint) : null,
    sizingFormula: 'shares = floor((capital * risk%) / stopDistance)',
  },
  inputWarnings: cfg.warnings || [],
  computedAt: new Date().toISOString(),
};

return [{ json: summary }];
