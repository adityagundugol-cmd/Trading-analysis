// Normalize the 9:20 short-straddle request.
// Body/query: { index, capital, lots, sl_percent, event_day, events, margin_per_lot }
//
// CONTRACT CONSTANTS (verify against current NSE circulars before relying on
// them — lot sizes and expiry weekdays have changed repeatedly since 2024):
//   NIFTY:     weekly expiry TUESDAY (post Sep-2025 NSE change), lot 75, strike step 50
//   BANKNIFTY: weeklies discontinued (SEBI 2024 rationalization) -> monthly only,
//              last Tuesday of month, lot 35, strike step 100

const CONTRACTS = {
  NIFTY: { yahoo: '^NSEI', step: 50, lot: 75, weekly: true, expiryWeekday: 2, label: 'NIFTY 50' },
  BANKNIFTY: { yahoo: '^NSEBANK', step: 100, lot: 35, weekly: false, expiryWeekday: 2, label: 'BANK NIFTY' },
};

const req = $input.first().json;
const body = req.body && typeof req.body === 'object' ? req.body : {};
const query = req.query && typeof req.query === 'object' ? req.query : {};
const pick = (k) => (body[k] !== undefined ? body[k] : query[k]);

const warnings = [];
const index = String(pick('index') || 'NIFTY').trim().toUpperCase().replace(/\s+/g, '');
if (!CONTRACTS[index]) {
  return [{ json: { valid: false, error: "Field 'index' must be NIFTY or BANKNIFTY (default NIFTY). Note: post-SEBI 2024 rationalization only NIFTY retains a weekly expiry." } }];
}
const c = CONTRACTS[index];
if (!c.weekly) warnings.push('BANKNIFTY weekly expiries were discontinued; this plan uses the nearest MONTHLY expiry, which decays far slower — the classic 9:20 straddle economics do not transfer 1:1.');

let capital = Number(pick('capital'));
if (!Number.isFinite(capital) || capital <= 0) { capital = 200000; warnings.push('No valid capital supplied; defaulting to INR 200,000.'); }

let lots = parseInt(pick('lots'), 10);
if (!Number.isFinite(lots) || lots < 1) { lots = 1; }

let slPercent = Number(pick('sl_percent'));
if (!Number.isFinite(slPercent) || slPercent <= 0) slPercent = 25;
if (slPercent > 100) { warnings.push('sl_percent above 100 is outside the studied 25-40 band; clamped to 100.'); slPercent = 100; }
if (slPercent < 25 || slPercent > 40) warnings.push(`sl_percent ${slPercent} is outside the commonly back-tested 25-40% band.`);

let marginPerLot = Number(pick('margin_per_lot'));
if (!Number.isFinite(marginPerLot) || marginPerLot <= 0) marginPerLot = 175000; // rough SEBI-norm estimate; broker-specific

const eventDay = pick('event_day') === true || String(pick('event_day')).toLowerCase() === 'true';
const events = Array.isArray(pick('events')) ? pick('events').map(String).slice(0, 10) : [];

return [{
  json: {
    valid: true,
    index, contract: c,
    capital, lots, slPercent, marginPerLot,
    eventDay, events,
    warnings,
    requestedAt: new Date().toISOString(),
  },
}];
