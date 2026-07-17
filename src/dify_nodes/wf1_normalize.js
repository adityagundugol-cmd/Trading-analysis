// Dify Code node (JavaScript): normalize & validate the stock-analysis inputs.
// @include core/normalize_core.js

function main({ symbol, exchange, capital, risk_percent }) {
  const cfg = normalizeStockInput({ symbol, exchange, capital, risk_percent });
  return {
    status: cfg.valid ? 'ok' : 'error',
    error: cfg.valid ? '' : cfg.error,
    cfg_json: JSON.stringify(cfg),
    symbol_out: cfg.symbol || '',
    exchange_label: cfg.exchange || '',
    yahoo_symbol_enc: cfg.valid ? encodeURIComponent(cfg.yahooSymbol) : '',
    news_query_enc: cfg.valid ? encodeURIComponent(cfg.newsQuery) : '',
    capital_out: cfg.capital || 0,
    risk_percent_out: cfg.riskPercent || 0,
    risk_amount: cfg.riskAmount || 0,
  };
}
