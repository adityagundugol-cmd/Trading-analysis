// ============================================================================
// 9:20 SHORT STRADDLE — DETERMINISTIC PLAN ENGINE
// Computes: ATM strike, expiry & DTE, leg-wise SL levels, breakevens, margin,
// worst-case double-stop estimate, session-timing state, rule checklist.
// Option premiums come from the NSE option-chain endpoint when reachable;
// when it is blocked (common from cloud IPs) the plan degrades to formula
// mode and says so explicitly — it never fabricates premiums.
// Pulls: 'Normalize Straddle Input', 'Fetch Index Spot', 'Fetch India VIX',
//        'Fetch NSE Option Chain'
// ============================================================================

const cfg = $('Normalize Straddle Input').first().json;
const spotResp = $('Fetch Index Spot').first().json;
const vixResp = $('Fetch India VIX').first().json;
const chainResp = $('Fetch NSE Option Chain').first().json;

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const IST_OFFSET_MIN = 330;

function parseChart(resp) {
  try {
    const r = resp && resp.chart && resp.chart.result && resp.chart.result[0];
    if (!r || !Array.isArray(r.timestamp)) return null;
    const q = r.indicators.quote[0];
    const bars = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      if (q.close[i] == null) continue;
      bars.push({ t: r.timestamp[i], o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i] });
    }
    return bars.length ? { meta: r.meta || {}, bars } : null;
  } catch (e) { return null; }
}

const nowUtc = new Date();
const nowIst = new Date(nowUtc.getTime() + IST_OFFSET_MIN * 60000);
const istHM = nowIst.getUTCHours() * 100 + nowIst.getUTCMinutes();
const istWeekday = nowIst.getUTCDay(); // 0=Sun
const istDateStr = nowIst.toISOString().slice(0, 10);

// --- spot -------------------------------------------------------------------
const spotChart = parseChart(spotResp);
if (!spotChart) {
  return [{ json: { valid: false, error: `Could not fetch index data for ${cfg.index} (${cfg.contract.yahoo}) from Yahoo Finance.` } }];
}
const spot = spotChart.meta.regularMarketPrice != null
  ? spotChart.meta.regularMarketPrice
  : spotChart.bars[spotChart.bars.length - 1].c;
const prevClose = spotChart.meta.chartPreviousClose != null
  ? spotChart.meta.chartPreviousClose
  : (spotChart.bars.length > 1 ? spotChart.bars[spotChart.bars.length - 2].c : spot);
const gapPct = ((spot - prevClose) / prevClose) * 100;

// --- VIX ----------------------------------------------------------------------
let vix = null, vixChangePct = null;
const vixChart = parseChart(vixResp);
if (vixChart) {
  const vb = vixChart.bars;
  vix = vixChart.meta.regularMarketPrice != null ? vixChart.meta.regularMarketPrice : vb[vb.length - 1].c;
  const vPrev = vb.length > 1 ? vb[vb.length - 2].c : null;
  if (vPrev) vixChangePct = ((vix - vPrev) / vPrev) * 100;
}

// --- ATM strike & expiry ------------------------------------------------------
const step = cfg.contract.step;
const atmStrike = Math.round(spot / step) * step;

function nextWeeklyExpiry(fromIst, weekday) {
  const d = new Date(fromIst.getTime());
  let add = (weekday - d.getUTCDay() + 7) % 7;
  // expiry day itself counts until market close (15:30 IST)
  if (add === 0 && (d.getUTCHours() * 100 + d.getUTCMinutes()) > 1530) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d;
}
function lastWeekdayOfMonth(year, monthIdx, weekday) {
  const d = new Date(Date.UTC(year, monthIdx + 1, 0)); // last day of month
  const back = (d.getUTCDay() - weekday + 7) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d;
}
let expiry;
if (cfg.contract.weekly) {
  expiry = nextWeeklyExpiry(nowIst, cfg.contract.expiryWeekday);
} else {
  expiry = lastWeekdayOfMonth(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), cfg.contract.expiryWeekday);
  if (expiry.toISOString().slice(0, 10) < istDateStr) {
    expiry = lastWeekdayOfMonth(nowIst.getUTCFullYear(), nowIst.getUTCMonth() + 1, cfg.contract.expiryWeekday);
  }
}
const expiryDateStr = expiry.toISOString().slice(0, 10);
const dte = Math.max(0, Math.round((Date.parse(expiryDateStr) - Date.parse(istDateStr)) / 86400000));
const isExpiryDay = dte === 0;

// --- NSE option chain (best effort) ------------------------------------------
let premiums = null, chainStats = null;
try {
  const records = chainResp && chainResp.records;
  if (records && Array.isArray(records.data) && records.expiryDates && records.expiryDates.length) {
    const nearest = records.expiryDates[0];
    const rows = records.data.filter((d) => d.expiryDate === nearest);
    let ceOi = 0, peOi = 0, maxCeOiStrike = null, maxPeOiStrike = null, maxCeOi = -1, maxPeOi = -1;
    let ceAtm = null, peAtm = null;
    for (const row of rows) {
      if (row.CE) {
        ceOi += row.CE.openInterest || 0;
        if ((row.CE.openInterest || 0) > maxCeOi) { maxCeOi = row.CE.openInterest; maxCeOiStrike = row.strikePrice; }
        if (row.strikePrice === atmStrike) ceAtm = row.CE.lastPrice;
      }
      if (row.PE) {
        peOi += row.PE.openInterest || 0;
        if ((row.PE.openInterest || 0) > maxPeOi) { maxPeOi = row.PE.openInterest; maxPeOiStrike = row.strikePrice; }
        if (row.strikePrice === atmStrike) peAtm = row.PE.lastPrice;
      }
    }
    if (ceAtm != null && peAtm != null && ceAtm > 0 && peAtm > 0) {
      premiums = { call: ceAtm, put: peAtm, source: 'NSE option chain (' + nearest + ')' };
    }
    chainStats = {
      nearestExpiry: nearest,
      pcrOi: ceOi > 0 ? r2(peOi / ceOi) : null,
      maxCallOiStrike: maxCeOiStrike,
      maxPutOiStrike: maxPeOiStrike,
    };
  }
} catch (e) { /* chain unavailable */ }

// --- money math ---------------------------------------------------------------
const lot = cfg.contract.lot;
const qty = lot * cfg.lots;
const slMult = 1 + cfg.slPercent / 100;

let legs = null, economics = null;
if (premiums) {
  const combined = premiums.call + premiums.put;
  legs = {
    sellCall: { strike: atmStrike, entryPremium: r2(premiums.call), stopLossLevel: r2(premiums.call * slMult) },
    sellPut: { strike: atmStrike, entryPremium: r2(premiums.put), stopLossLevel: r2(premiums.put * slMult) },
  };
  economics = {
    combinedPremium: r2(combined),
    maxProfitINR: r2(combined * qty),
    upperBreakeven: r2(atmStrike + combined),
    lowerBreakeven: r2(atmStrike - combined),
    singleStopLossINR: r2((cfg.slPercent / 100) * Math.max(premiums.call, premiums.put) * qty),
    doubleStopWorstCaseINR: r2((cfg.slPercent / 100) * combined * qty),
    note: 'Loss estimates exclude slippage; fast moves routinely fill stop-market orders beyond the trigger.',
  };
} else {
  legs = {
    sellCall: { strike: atmStrike, entryPremium: null, stopLossRule: `buy back if premium >= entry x ${slMult}` },
    sellPut: { strike: atmStrike, entryPremium: null, stopLossRule: `buy back if premium >= entry x ${slMult}` },
    premiumNote: 'Live ATM premiums unavailable (NSE option-chain endpoint blocked or empty). Read both premiums from your terminal at 9:20 and apply the SL formula; do NOT guess premiums.',
  };
}

const marginRequired = cfg.marginPerLot * cfg.lots;
const capitalCovers = () => cfg.capital >= marginRequired;

// --- rule checklist -------------------------------------------------------------
const checklist = [];
const add = (rule, status, detail) => checklist.push({ rule, status, detail });

add('Entry timing 9:20 IST', istHM >= 920 && istHM <= 930 ? 'PASS' : 'WARN',
  istHM < 920 ? 'Before entry window; plan is preparatory.' : istHM > 930 ? 'Past the 9:20 window; entering late changes the IV-crush edge this ruleset was tested on.' : 'Inside entry window.');
add('Trading day', istWeekday >= 1 && istWeekday <= 5 ? 'PASS' : 'FAIL', istWeekday === 0 || istWeekday === 6 ? 'Weekend — market closed.' : 'Weekday.');
add('Event-day exclusion', cfg.eventDay || cfg.events.length ? 'FAIL' : 'UNVERIFIED',
  cfg.eventDay || cfg.events.length
    ? `Caller flagged event(s): ${cfg.events.join('; ') || 'event_day=true'}. Ruleset excludes RBI/budget/election/Fed days — stand aside.`
    : 'No events flagged by caller. The workflow has no economic-calendar feed: verify RBI/Fed/CPI/results calendar manually before entry.');
add('Expiry-day caution', isExpiryDay ? 'WARN' : 'PASS', isExpiryDay ? 'Entry day IS expiry day: fastest theta but highest gamma; whipsaw double-stops are most violent today.' : `DTE ${dte}.`);
add('Gap size', Math.abs(gapPct) <= 0.7 ? 'PASS' : 'WARN', `Gap ${r2(gapPct)}% vs prev close. Gap-and-go trend days are this strategy's primary loss mode.`);
add('India VIX', vix == null ? 'UNVERIFIED' : vix <= 20 ? 'PASS' : 'WARN', vix == null ? 'VIX feed unavailable.' : `VIX ${r2(vix)} (${r2(vixChangePct)}% vs prev). >20 = elevated fear; rich premium but violent ranges.`);
add('Margin coverage', capitalCovers() ? 'PASS' : 'FAIL', `Estimated margin ${marginRequired.toLocaleString('en-IN')} INR for ${cfg.lots} lot(s) vs capital ${cfg.capital.toLocaleString('en-IN')} INR. Estimate only — confirm with your broker's margin calculator.`);

const failed = checklist.filter((x) => x.status === 'FAIL');

return [{
  json: {
    valid: true,
    strategy: '9:20 ATM short straddle (leg-wise SL, time exit)',
    index: cfg.index,
    contractAssumptions: {
      lotSize: lot,
      strikeStep: step,
      expiryConvention: cfg.contract.weekly ? 'weekly, Tuesday (NSE post-Sep-2025)' : 'monthly, last Tuesday',
      note: 'Lot sizes and expiry weekdays have changed several times since 2024 — verify against current NSE circulars.',
    },
    market: {
      spot: r2(spot), prevClose: r2(prevClose), gapPct: r2(gapPct),
      indiaVix: r2(vix), vixChangePct: r2(vixChangePct),
      sessionClockIST: nowIst.toISOString().slice(11, 16),
      dateIST: istDateStr,
    },
    plan: {
      atmStrike, expiryDate: expiryDateStr, daysToExpiry: dte,
      entryTime: '09:20 IST', exitTime: '15:15 IST (hard time exit, both legs)',
      slPercentPerLeg: cfg.slPercent,
      reEntry: 'none (base version)', adjustment: 'none (base version)',
      lots: cfg.lots, quantityPerLeg: qty,
      legs,
      economics,
      marginEstimateINR: marginRequired,
    },
    optionChainStats: chainStats,
    ruleChecklist: checklist,
    verdictHint: failed.length ? 'STAND_ASIDE' : 'RULES_SATISFIED_SO_FAR',
    failedRules: failed.map((f) => f.rule),
    inputWarnings: cfg.warnings,
    computedAt: new Date().toISOString(),
  },
}];
