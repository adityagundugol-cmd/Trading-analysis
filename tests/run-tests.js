#!/usr/bin/env node
'use strict';
// Test harness for the BUILT workflow JSON: extracts each Code node's payload
// from workflows/*.json and executes it against Yahoo-schema fixtures with
// stubbed n8n globals ($input, $). Zero dependencies.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; }
  else { failed++; console.error(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function section(title) { console.log(`\n== ${title}`); }

// ---------------------------------------------------------------- helpers --
const wfCache = {};
function getCode(wfFile, nodeName) {
  if (!wfCache[wfFile]) wfCache[wfFile] = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows', wfFile), 'utf8'));
  const n = wfCache[wfFile].nodes.find((x) => x.name === nodeName);
  if (!n) throw new Error(`node '${nodeName}' not found in ${wfFile}`);
  return n.parameters.jsCode;
}
function runNode(code, { items = [{ json: {} }], nodes = {} } = {}) {
  const wrap = (its) => ({ first: () => its[0], all: () => its, item: its[0] });
  const $input = wrap(items);
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`test stub has no data for node '${name}'`);
    return wrap(nodes[name]);
  };
  // eslint-disable-next-line no-new-func
  return new Function('$input', '$', code)($input, $);
}
const j = (obj) => [{ json: obj }];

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

// 5 sessions x 25 15m bars, gently rising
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

// ===========================================================================
section('WF1: Normalize Input');
{
  const code = getCode('01-stock-analysis-agent.json', 'Normalize Input');
  let out = runNode(code, { items: j({ body: { symbol: 'reliance', capital: 500000, risk_percent: 1 } }) })[0].json;
  check('valid symbol accepted', out.valid === true);
  check('NSE suffix applied', out.yahooSymbol === 'RELIANCE.NS', out.yahooSymbol);
  check('risk amount computed', out.riskAmount === 5000, String(out.riskAmount));

  out = runNode(code, { items: j({ body: {} }) })[0].json;
  check('missing symbol rejected', out.valid === false && /symbol/i.test(out.error));

  out = runNode(code, { items: j({ body: { symbol: 'NIFTY' } }) })[0].json;
  check('index mapped to Yahoo', out.yahooSymbol === '^NSEI' && out.isIndex === true, out.yahooSymbol);

  out = runNode(code, { items: j({ body: { symbol: 'TCS.BO' } }) })[0].json;
  check('.BO suffix strips to BSE', out.yahooSymbol === 'TCS.BO' && out.exchange === 'BSE');

  out = runNode(code, { items: j({ body: { symbol: 'INFY', risk_percent: 5 } }) })[0].json;
  check('risk clamped to Module 7 cap', out.riskPercent === 2 && out.warnings.some((w) => /clamped/.test(w)));

  out = runNode(code, { items: j({ body: { symbol: 'BAD SYMBOL!' } }) })[0].json;
  check('bad characters rejected', out.valid === false);

  out = runNode(code, { items: j({ query: { symbol: 'TCS' }, body: {} }) })[0].json;
  check('query params accepted', out.valid === true && out.yahooSymbol === 'TCS.NS');
}

section('WF1: Compute Indicators & SMC — happy path');
{
  const code = getCode('01-stock-analysis-agent.json', 'Compute Indicators & SMC');
  const daily = genDailyUptrend(250);
  const intra = genIntraday();
  const cfgItem = j({ symbol: 'RELIANCE', exchange: 'NSE', yahooSymbol: 'RELIANCE.NS', capital: 500000, riskPercent: 1, riskAmount: 5000, warnings: [] });
  const out = runNode(code, {
    nodes: {
      'Normalize Input': cfgItem,
      'Fetch Daily OHLCV': j(chartFixture(daily)),
      'Fetch Intraday 15m': j(chartFixture(intra)),
    },
  })[0].json;

  check('valid output', out.valid === true, out.error);
  check('regime detects uptrend', /uptrend/.test(out.daily.regime), out.daily.regime);
  check('structure trend up', out.daily.structureTrend === 'up', out.daily.structureTrend);
  check('has bullish structure events', (out.daily.lastStructureEvents || []).some((e) => /bullish/.test(e.type)), JSON.stringify(out.daily.lastStructureEvents));
  check('ema20 finite', Number.isFinite(out.daily.ema20));
  check('rsi in range', out.daily.rsi14 > 0 && out.daily.rsi14 <= 100, String(out.daily.rsi14));
  check('atr positive', out.daily.atr14 > 0);
  check('dealing range present', out.daily.dealingRange && ['premium', 'discount'].includes(out.daily.dealingRange.zone), JSON.stringify(out.daily.dealingRange));
  check('range position clamped 0..1', out.daily.dealingRange.position >= 0 && out.daily.dealingRange.position <= 1, String(out.daily.dealingRange.position));
  check('uptrend last impulse up', out.daily.dealingRange.lastImpulse === 'up', out.daily.dealingRange.lastImpulse);
  check('fib retracements present', out.daily.dealingRange && Number.isFinite(out.daily.dealingRange.retracements['61.8%']));
  check('sr zones structured', Array.isArray(out.daily.srZones.above) && Array.isArray(out.daily.srZones.below));
  check('intraday block present', out.intraday15m !== null);
  check('intraday structure detected', out.intraday15m.regime !== 'insufficient-data', out.intraday15m.regime);
  check('vwap computed', Number.isFinite(out.intraday15m.vwap), String(out.intraday15m && out.intraday15m.vwap));
  check('opening range present', out.intraday15m.openingRange && Number.isFinite(out.intraday15m.openingRange.high));
  check('macd present', out.intraday15m.macd && Number.isFinite(out.intraday15m.macd.hist));
  check('quote fields sane', out.quote.price > 0 && out.quote.prevClose > 0 && Number.isFinite(out.quote.dayChangePct));
  check('52w high >= low', out.quote.high52w >= out.quote.low52w);
  check('size example integer', Number.isInteger(out.risk.sizeExampleShares) && out.risk.sizeExampleShares > 0);
}

section('WF1: Compute — exact-value micro checks');
{
  const code = getCode('01-stock-analysis-agent.json', 'Compute Indicators & SMC');
  const days = lastWeekdays(63);
  const cfgItem = j({ symbol: 'X', exchange: 'NSE', yahooSymbol: 'X.NS', capital: 100000, riskPercent: 1, riskAmount: 1000, warnings: [] });

  // constant bars: EMA == constant, ATR == fixed range; then a crafted bullish FVG at the end
  const flat = days.map((d) => ({ t: sessionOpenTs(d), o: 100, h: 102, l: 98, c: 100, v: 500000 }));
  flat[60] = { t: flat[60].t, o: 100, h: 102, l: 98, c: 100, v: 500000 }; // c1
  flat[61] = { t: flat[61].t, o: 100, h: 106, l: 99, c: 105, v: 900000 }; // impulse
  flat[62] = { t: flat[62].t, o: 105, h: 108, l: 103.5, c: 107, v: 900000 }; // c3: low 103.5 > c1 high 102
  const out = runNode(code, {
    nodes: {
      'Normalize Input': cfgItem,
      'Fetch Daily OHLCV': j(chartFixture(flat)),
      'Fetch Intraday 15m': j({}),
    },
  })[0].json;
  check('valid without intraday', out.valid === true && out.intraday15m === null);
  check('EMA of near-constant series ~100', Math.abs(out.daily.ema50 - 100) < 1.5, String(out.daily.ema50));
  const fvg = (out.daily.fvgs || []).find((g) => g.dir === 'bullish');
  check('bullish FVG detected', !!fvg, JSON.stringify(out.daily.fvgs));
  check('FVG bounds exact [102, 103.5]', fvg && fvg.bottom === 102 && fvg.top === 103.5, fvg && `${fvg.bottom}..${fvg.top}`);
  check('FVG unmitigated', fvg && fvg.state === 'unmitigated', fvg && fvg.state);

  // monotonic rise: RSI must be exactly 100 (no losses)
  const rising = days.map((d, i) => ({ t: sessionOpenTs(d), o: 100 + i, h: 101.5 + i, l: 99.5 + i, c: 100.5 + i, v: 500000 }));
  const out2 = runNode(code, {
    nodes: {
      'Normalize Input': cfgItem,
      'Fetch Daily OHLCV': j(chartFixture(rising)),
      'Fetch Intraday 15m': j({}),
    },
  })[0].json;
  check('RSI = 100 on monotonic rise', out2.daily.rsi14 === 100, String(out2.daily.rsi14));
  check('ATR exact on constant true range', Math.abs(out2.daily.atr14 - 2) < 0.01, String(out2.daily.atr14));

  // equal highs -> BSL liquidity pool
  const eq = days.map((d) => ({ t: sessionOpenTs(d), o: 100, h: 101, l: 99, c: 100, v: 500000 }));
  eq[30] = { t: eq[30].t, o: 100, h: 110, l: 99, c: 101, v: 500000 };
  eq[45] = { t: eq[45].t, o: 100, h: 110, l: 99, c: 101, v: 500000 };
  const out3 = runNode(code, {
    nodes: {
      'Normalize Input': cfgItem,
      'Fetch Daily OHLCV': j(chartFixture(eq)),
      'Fetch Intraday 15m': j({}),
    },
  })[0].json;
  const pool = (out3.daily.liquidityPools || []).find((p) => /equal-highs/.test(p.kind));
  check('equal highs pool detected at 110', pool && pool.price === 110 && pool.touches === 2, JSON.stringify(out3.daily.liquidityPools));

  // hard failure: garbage responses -> valid:false with actionable error
  const bad = runNode(code, {
    nodes: {
      'Normalize Input': cfgItem,
      'Fetch Daily OHLCV': j({ data: '<html>blocked</html>' }),
      'Fetch Intraday 15m': j({}),
    },
  })[0].json;
  check('garbage daily data fails loud', bad.valid === false && /Yahoo/.test(bad.error));
}

section('WF1: Parse News RSS');
{
  const code = getCode('01-stock-analysis-agent.json', 'Parse News RSS');
  const xml = fs.readFileSync(path.join(__dirname, 'fixtures/news_rss.xml'), 'utf8');
  const out = runNode(code, { items: j({ data: xml }) })[0].json;
  check('3 headlines parsed', out.newsCount === 3, String(out.newsCount));
  check('CDATA decoded', out.news[0].title.includes('retail & Jio growth'), out.news[0].title);
  check('entities decoded', out.news[2].title.includes('"raised"'), out.news[2].title);
  check('source extracted', out.news[0].source === 'Economic Times', out.news[0].source);

  const empty = runNode(code, { items: j({ data: '<html>captcha</html>' }) })[0].json;
  check('non-RSS degrades gracefully', empty.newsAvailable === false && empty.newsCount === 0);
  const noData = runNode(code, { items: j({}) })[0].json;
  check('missing body degrades gracefully', noData.newsAvailable === false);
}

section('WF1: Assemble Report');
{
  const code = getCode('01-stock-analysis-agent.json', 'Assemble Report');
  const market = { instrument: { symbol: 'RELIANCE' }, quote: { price: 2500 }, daily: {}, intraday15m: null, risk: {} };
  const out = runNode(code, {
    nodes: {
      'Normalize Input': j({ warnings: ['w1'] }),
      'Compute Indicators & SMC': j(market),
      'Parse News RSS': j({ news: [{ title: 't' }] }),
      'SMC Structure Analyst': j({ output: '```json\n{"htf_bias":"bullish"}\n```' }),
      'News & Context Analyst': j({ output: '{"sentiment":"neutral"}' }),
      'Trade Plan Strategist': j({ output: 'Here is my analysis: {"stand_aside":true,"model_check":[]} — end.' }),
      'Risk Manager Audit': j({ output: '{"verdict":"STAND_ASIDE_CONFIRMED"}' }),
    },
  })[0].json;
  check('fenced JSON parsed', out.agent_1_market_structure.htf_bias === 'bullish');
  check('plain JSON parsed', out.agent_2_news_context.sentiment === 'neutral');
  check('JSON amid prose parsed', out.agent_3_trade_plan.stand_aside === true);
  check('verdict lifted from audit', out.final_verdict === 'STAND_ASIDE_CONFIRMED', out.final_verdict);
  check('exact disclaimer line', out.disclaimer === DISCLAIMER);
  check('warnings propagated', out.input_warnings[0] === 'w1');

  const out2 = runNode(code, {
    nodes: {
      'Normalize Input': j({ warnings: [] }),
      'Compute Indicators & SMC': j(market),
      'Parse News RSS': j({ news: [] }),
      'SMC Structure Analyst': j({ output: 'not json at all' }),
      'News & Context Analyst': j({ output: '{"sentiment":"mixed"}' }),
      'Trade Plan Strategist': j({ output: '{"stand_aside":false}' }),
      'Risk Manager Audit': j({ output: 'total garbage' }),
    },
  })[0].json;
  check('unparsable output kept as raw text', out2.agent_1_market_structure.unparsed_text === 'not json at all');
  check('verdict falls back', typeof out2.final_verdict === 'string' && out2.final_verdict.length > 0);
}

// ===========================================================================
section('WF2: Normalize Straddle Input');
{
  const code = getCode('02-straddle-920-dayplan.json', 'Normalize Straddle Input');
  let out = runNode(code, { items: j({ body: {} }) })[0].json;
  check('defaults to NIFTY', out.index === 'NIFTY' && out.contract.lot === 75 && out.contract.step === 50);
  check('default SL 25%', out.slPercent === 25);

  out = runNode(code, { items: j({ body: { index: 'banknifty' } }) })[0].json;
  check('BANKNIFTY accepted with monthly warning', out.index === 'BANKNIFTY' && out.warnings.some((w) => /monthly/i.test(w)));

  out = runNode(code, { items: j({ body: { index: 'FINNIFTY' } }) })[0].json;
  check('unsupported index rejected', out.valid === false);

  out = runNode(code, { items: j({ body: { sl_percent: 60 } }) })[0].json;
  check('off-band SL warned', out.warnings.some((w) => /25-40/.test(w)));
}

section('WF2: Compute Straddle Plan');
{
  const code = getCode('02-straddle-920-dayplan.json', 'Compute Straddle Plan');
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
  const run = (cfgOverride = {}, chainResp = chain) => runNode(code, {
    nodes: {
      'Normalize Straddle Input': j({ ...cfg, ...cfgOverride }),
      'Fetch Index Spot': j(chartFixture(spotBars, { regularMarketPrice: 24983.4 })),
      'Fetch India VIX': j(chartFixture(vixBars, { regularMarketPrice: 14.2 })),
      'Fetch NSE Option Chain': j(chainResp),
    },
  })[0].json;

  const out = run();
  check('valid plan', out.valid === true, out.error);
  check('ATM strike rounds to 25000', out.plan.atmStrike === 25000, String(out.plan.atmStrike));
  const expiryWd = new Date(out.plan.expiryDate + 'T00:00:00Z').getUTCDay();
  check('NIFTY expiry lands on Tuesday', expiryWd === 2, `${out.plan.expiryDate} wd=${expiryWd}`);
  check('DTE within a week', out.plan.daysToExpiry >= 0 && out.plan.daysToExpiry <= 7, String(out.plan.daysToExpiry));
  check('premiums lifted from chain', out.plan.legs.sellCall.entryPremium === 180 && out.plan.legs.sellPut.entryPremium === 170);
  check('leg SL = premium x 1.25', out.plan.legs.sellCall.stopLossLevel === 225 && out.plan.legs.sellPut.stopLossLevel === 212.5);
  check('breakevens = strike +/- combined', out.plan.economics.upperBreakeven === 25350 && out.plan.economics.lowerBreakeven === 24650);
  check('max profit = combined x qty', out.plan.economics.maxProfitINR === 350 * 75, String(out.plan.economics.maxProfitINR));
  check('double-stop estimate exact', out.plan.economics.doubleStopWorstCaseINR === 0.25 * 350 * 75, String(out.plan.economics.doubleStopWorstCaseINR));
  check('PCR computed', out.optionChainStats && out.optionChainStats.pcrOi === Math.round((9000 + 11000 + 4000) / (5000 + 12000 + 8000) * 100) / 100, JSON.stringify(out.optionChainStats));
  check('VIX captured', out.market.indiaVix === 14.2);

  const noChain = run({}, {});
  check('formula mode without chain', noChain.plan.legs.sellCall.entryPremium === null && /terminal/.test(noChain.plan.legs.premiumNote));
  check('no fabricated economics', noChain.plan.economics === null || noChain.plan.economics === undefined);

  const eventOut = run({ eventDay: true, events: ['RBI policy 10:00'] });
  check('event day forces stand-aside', eventOut.verdictHint === 'STAND_ASIDE' && eventOut.failedRules.includes('Event-day exclusion'));

  const poorOut = run({ capital: 50000 });
  check('insufficient margin fails checklist', poorOut.failedRules.includes('Margin coverage'));

  const bn = runNode(code, {
    nodes: {
      'Normalize Straddle Input': j({ ...cfg, index: 'BANKNIFTY', contract: { yahoo: '^NSEBANK', step: 100, lot: 35, weekly: false, expiryWeekday: 2, label: 'BANK NIFTY' } }),
      'Fetch Index Spot': j(chartFixture(spotBars, { regularMarketPrice: 51230 })),
      'Fetch India VIX': j(chartFixture(vixBars)),
      'Fetch NSE Option Chain': j({}),
    },
  })[0].json;
  check('BANKNIFTY strike step 100', bn.plan.atmStrike % 100 === 0, String(bn.plan.atmStrike));
  const bnWd = new Date(bn.plan.expiryDate + 'T00:00:00Z').getUTCDay();
  check('BANKNIFTY monthly expiry on Tuesday, not in past', bnWd === 2 && bn.plan.expiryDate >= new Date().toISOString().slice(0, 10) === true, bn.plan.expiryDate);
}

section('WF2: Assemble Straddle Plan');
{
  const code = getCode('02-straddle-920-dayplan.json', 'Assemble Straddle Plan');
  const out = runNode(code, {
    nodes: {
      'Compute Straddle Plan': j({ verdictHint: 'RULES_SATISFIED_SO_FAR', plan: {} }),
      'Straddle Risk Officer': j({ output: '```json\n{"verdict":"CONDITIONAL","conditions":["verify RBI calendar"]}\n```' }),
    },
  })[0].json;
  check('officer verdict wins', out.final_verdict === 'CONDITIONAL');
  check('exact disclaimer line', out.disclaimer === DISCLAIMER);
  check('caveats include crowding decay', out.honest_caveats.some((c) => /decayed/.test(c)));
}

// ===========================================================================
section('WF3: Build Ticker List + Aggregate');
{
  const tickCode = getCode('03-premarket-ooda-brief.json', 'Build Ticker List');
  const items = runNode(tickCode, { items: j({ source: 'webhook' }) });
  check('18 instruments emitted', items.length === 18, String(items.length));
  check('source propagated', items.every((i) => i.json.source === 'webhook'));
  check('india anchors present', items.some((i) => i.json.ticker === '^NSEI') && items.some((i) => i.json.ticker === '^INDIAVIX'));

  const aggCode = getCode('03-premarket-ooda-brief.json', 'Aggregate Global Data');
  const days = lastWeekdays(5);
  const mk = (base) => chartFixture(days.map((d, i) => ({ t: sessionOpenTs(d), o: base + i, h: base + i + 2, l: base + i - 2, c: base + i + 1, v: 0 })));
  const tickers = [
    { json: { ticker: '^GSPC', label: 'S&P 500', group: 'us', source: 'schedule' } },
    { json: { ticker: '^NSEI', label: 'NIFTY 50', group: 'india', source: 'schedule' } },
    { json: { ticker: 'BZ=F', label: 'Brent Crude', group: 'commodities', source: 'schedule' } },
  ];
  const out = runNode(aggCode, {
    items: [{ json: mk(5000) }, { json: mk(25000) }, { json: { error: 'blocked' } }],
    nodes: { 'Build Ticker List': tickers },
  })[0].json;
  check('groups formed', out.markets.us && out.markets.india, JSON.stringify(Object.keys(out.markets)));
  check('change % computed', Number.isFinite(out.markets.us[0].changePct));
  check('failed feed listed as gap', out.unavailable.includes('Brent Crude'), JSON.stringify(out.unavailable));
  check('source carried', out.source === 'schedule');
}

section('WF3: Assemble Brief');
{
  const code = getCode('03-premarket-ooda-brief.json', 'Assemble Brief');
  const out = runNode(code, {
    nodes: {
      'Aggregate Global Data': j({ source: 'webhook', markets: {}, unavailable: [] }),
      'Parse News RSS': j({ news: [] }),
      'Pre-Market OODA Analyst': j({ output: '{"risk_tone":"mixed","market_thesis":"..."}' }),
    },
  })[0].json;
  check('brief parsed', out.ooda_brief.risk_tone === 'mixed');
  check('source kept for routing', out.source === 'webhook');
  check('exact disclaimer line', out.disclaimer === DISCLAIMER);
  check('no-trade-calls scope note', /Decide and Act/.test(out.scope_note));
}

section('Prompts: mandated disclaimer wording');
{
  for (const p of ['risk_manager', 'straddle_risk_officer', 'premarket_ooda_analyst']) {
    const text = fs.readFileSync(path.join(ROOT, 'src/prompts', `${p}.md`), 'utf8');
    check(`${p} carries exact disclaimer`, text.includes(DISCLAIMER));
  }
}

// ===========================================================================
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
