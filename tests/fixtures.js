'use strict';
// Shared test fixtures: deterministic OHLCV generators in Yahoo v8 chart shape.

const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

// Yahoo v8 chart fixture from bar array [{t,o,h,l,c,v}]
function chartFixture(bars, metaExtra = {}) {
  return {
    chart: {
      result: [{
        meta: {
          gmtoffset: 19800, currency: 'INR', exchangeTimezoneName: 'Asia/Kolkata',
          regularMarketPrice: bars[bars.length - 1].c,
          chartPreviousClose: bars.length > 1 ? bars[bars.length - 2].c : bars[0].c,
          ...metaExtra,
        },
        timestamp: bars.map((b) => b.t),
        indicators: { quote: [{ open: bars.map((b) => b.o), high: bars.map((b) => b.h), low: bars.map((b) => b.l), close: bars.map((b) => b.c), volume: bars.map((b) => b.v) }] },
      }],
      error: null,
    },
  };
}

// last N weekdays ending today (UTC-day math; bar stamped 09:15 IST = 03:45 UTC)
function lastWeekdays(n) {
  const days = [];
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  while (days.length < n) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) days.unshift(new Date(d.getTime()));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}
const sessionOpenTs = (day) => Math.floor(day.getTime() / 1000) + 13500; // 03:45 UTC

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// zig-zag uptrend daily series: 4 bars up, 2 bars down, net rising (HH+HL)
function genDailyUptrend(n) {
  const days = lastWeekdays(n);
  const rnd = mulberry32(42);
  const bars = [];
  let c = 2000;
  for (let i = 0; i < n; i++) {
    const up = i % 6 < 4;
    const move = (up ? 12 : -8) * (1 + rnd() * 0.3);
    const o = c;
    c = Math.round((c + move) * 100) / 100;
    const h = Math.max(o, c) + 3 + rnd() * 2;
    const l = Math.min(o, c) - 3 - rnd() * 2;
    bars.push({ t: sessionOpenTs(days[i]), o, h: Math.round(h * 100) / 100, l: Math.round(l * 100) / 100, c, v: 1000000 + Math.floor(rnd() * 400000) });
  }
  return bars;
}

// 5 sessions x 25 15m bars, gently rising, randomized wicks
function genIntraday() {
  const days = lastWeekdays(5);
  const rnd = mulberry32(7);
  const bars = [];
  let c = 2380;
  for (const day of days) {
    for (let i = 0; i < 25; i++) {
      const o = c;
      c = Math.round((c + (rnd() - 0.45) * 6) * 100) / 100;
      bars.push({ t: sessionOpenTs(day) + i * 900, o, h: Math.max(o, c) + 0.5 + rnd() * 2, l: Math.min(o, c) - 0.5 - rnd() * 2, c, v: 40000 + Math.floor(rnd() * 20000) });
    }
  }
  return bars;
}

// Straddle fixtures shared by both platform suites
function straddleFixtures() {
  const days = lastWeekdays(5);
  const spotBars = days.map((d, i) => ({ t: sessionOpenTs(d), o: 24900 + i * 20, h: 24990 + i * 20, l: 24880 + i * 20, c: 24950 + i * 20, v: 0 }));
  spotBars[spotBars.length - 1].c = 24983.4;
  const vixBars = days.map((d) => ({ t: sessionOpenTs(d), o: 14, h: 15, l: 13.8, c: 14.2, v: 0 }));
  const cfg = {
    valid: true, index: 'NIFTY',
    contract: { yahoo: '^NSEI', step: 50, lot: 75, weekly: true, expiryWeekday: 2, label: 'NIFTY 50' },
    capital: 200000, lots: 1, slPercent: 25, marginPerLot: 175000, eventDay: false, events: [], warnings: [],
  };
  const chain = {
    records: {
      expiryDates: ['14-Jul-2026'],
      data: [
        { strikePrice: 24950, expiryDate: '14-Jul-2026', CE: { lastPrice: 210, openInterest: 5000 }, PE: { lastPrice: 150, openInterest: 9000 } },
        { strikePrice: 25000, expiryDate: '14-Jul-2026', CE: { lastPrice: 180, openInterest: 12000 }, PE: { lastPrice: 170, openInterest: 11000 } },
        { strikePrice: 25050, expiryDate: '14-Jul-2026', CE: { lastPrice: 150, openInterest: 8000 }, PE: { lastPrice: 200, openInterest: 4000 } },
      ],
    },
  };
  return { spotBars, vixBars, cfg, chain };
}

module.exports = {
  DISCLAIMER, chartFixture, lastWeekdays, sessionOpenTs, mulberry32,
  genDailyUptrend, genIntraday, straddleFixtures,
};
