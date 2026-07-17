// n8n shim: normalize & validate the incoming webhook request.
// Accepts JSON body or query params: { symbol, exchange, capital, risk_percent }
// @include core/normalize_core.js

const req = $input.first().json;
const body = req.body && typeof req.body === 'object' ? req.body : {};
const query = req.query && typeof req.query === 'object' ? req.query : {};
const pick = (k) => (body[k] !== undefined ? body[k] : query[k]);

return [{
  json: normalizeStockInput({
    symbol: pick('symbol'),
    exchange: pick('exchange'),
    capital: pick('capital'),
    risk_percent: pick('risk_percent'),
  }),
}];
