// Normalize & validate the incoming webhook request.
// Accepts JSON body or query params: { symbol, exchange, capital, risk_percent }
// Emits one item: { valid, error?, symbol, yahooSymbol, exchange, isIndex,
//                   capital, riskPercent, riskAmount, newsQuery, warnings[] }

const req = $input.first().json;
const body = req.body && typeof req.body === 'object' ? req.body : {};
const query = req.query && typeof req.query === 'object' ? req.query : {};
const pick = (k) => (body[k] !== undefined ? body[k] : query[k]);

const warnings = [];

// --- symbol ---------------------------------------------------------------
let raw = pick('symbol');
if (raw === undefined || raw === null || String(raw).trim() === '') {
  return [{ json: { valid: false, error: "Missing required field 'symbol'. POST JSON like {\"symbol\": \"RELIANCE\"} (NSE ticker, BSE ticker with exchange=BSE, or NIFTY / BANKNIFTY / SENSEX)." } }];
}
let symbol = String(raw).trim().toUpperCase();

// --- exchange -------------------------------------------------------------
let exchange = String(pick('exchange') || 'NSE').trim().toUpperCase();
if (symbol.endsWith('.NS')) { symbol = symbol.slice(0, -3); exchange = 'NSE'; }
if (symbol.endsWith('.BO')) { symbol = symbol.slice(0, -3); exchange = 'BSE'; }
if (exchange !== 'NSE' && exchange !== 'BSE') {
  return [{ json: { valid: false, error: "Field 'exchange' must be 'NSE' or 'BSE' (default NSE)." } }];
}

if (!/^[A-Z0-9&\-]{1,25}$/.test(symbol)) {
  return [{ json: { valid: false, error: `Symbol '${symbol}' contains unsupported characters. Use the plain NSE/BSE ticker, e.g. RELIANCE, TCS, M&M, BAJAJ-AUTO.` } }];
}

// --- index mapping (Yahoo Finance symbols) ---------------------------------
const INDEX_MAP = {
  NIFTY: '^NSEI', NIFTY50: '^NSEI', 'NIFTY-50': '^NSEI',
  BANKNIFTY: '^NSEBANK', NIFTYBANK: '^NSEBANK',
  SENSEX: '^BSESN',
  INDIAVIX: '^INDIAVIX', VIX: '^INDIAVIX',
};
const isIndex = Object.prototype.hasOwnProperty.call(INDEX_MAP, symbol);
const yahooSymbol = isIndex
  ? INDEX_MAP[symbol]
  : symbol + (exchange === 'BSE' ? '.BO' : '.NS');

// --- risk inputs (Module 7: risk per trade <= 1-2% of equity) ---------------
let capital = Number(pick('capital'));
if (!Number.isFinite(capital) || capital <= 0) {
  capital = 100000;
  warnings.push('No valid capital supplied; defaulting to INR 100,000 for position-sizing examples.');
}
let riskPercent = Number(pick('risk_percent'));
if (!Number.isFinite(riskPercent) || riskPercent <= 0) {
  riskPercent = 1;
  warnings.push('No valid risk_percent supplied; defaulting to 1% per Module 7.');
}
if (riskPercent > 2) {
  warnings.push(`Requested risk ${riskPercent}% exceeds the Module 7 hard cap; clamped to 2%.`);
  riskPercent = 2;
}

const companyHint = isIndex ? symbol : symbol.replace(/-/g, ' ');
const newsQuery = isIndex
  ? `${companyHint} index market outlook India`
  : `"${companyHint}" stock NSE OR BSE India`;

return [{
  json: {
    valid: true,
    symbol,
    exchange: isIndex ? 'INDEX' : exchange,
    isIndex,
    yahooSymbol,
    capital,
    riskPercent,
    riskAmount: Math.round(capital * riskPercent) / 100,
    newsQuery,
    warnings,
    requestedAt: new Date().toISOString(),
  },
}];
