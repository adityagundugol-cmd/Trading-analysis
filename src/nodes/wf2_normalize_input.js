// n8n shim: normalize the 9:20 short-straddle request.
// Body/query: { index, capital, lots, sl_percent, event_day, events, margin_per_lot }
// @include core/straddle_normalize_core.js

const req = $input.first().json;
const body = req.body && typeof req.body === 'object' ? req.body : {};
const query = req.query && typeof req.query === 'object' ? req.query : {};
const pick = (k) => (body[k] !== undefined ? body[k] : query[k]);

return [{
  json: normalizeStraddleInput({
    index: pick('index'),
    capital: pick('capital'),
    lots: pick('lots'),
    sl_percent: pick('sl_percent'),
    margin_per_lot: pick('margin_per_lot'),
    event_day: pick('event_day'),
    events: Array.isArray(pick('events')) ? pick('events') : [],
  }),
}];
