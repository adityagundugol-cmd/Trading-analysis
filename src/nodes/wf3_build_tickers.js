// Emit one item per instrument for the global pre-market scan.
// The downstream HTTP node executes once per item ({{ $json.ticker }}).
// OODA Observe scope: US close, Asia, Europe, commodities, currency, yields,
// crypto risk proxy, and the Indian anchors (Nifty, Bank Nifty, India VIX).

const source = $input.first().json.source || 'unknown';

const TICKERS = [
  { ticker: '^GSPC', label: 'S&P 500', group: 'us' },
  { ticker: '^DJI', label: 'Dow Jones', group: 'us' },
  { ticker: '^IXIC', label: 'Nasdaq Composite', group: 'us' },
  { ticker: '^N225', label: 'Nikkei 225', group: 'asia' },
  { ticker: '^HSI', label: 'Hang Seng', group: 'asia' },
  { ticker: '000001.SS', label: 'Shanghai Composite', group: 'asia' },
  { ticker: '^KS11', label: 'Kospi', group: 'asia' },
  { ticker: '^FTSE', label: 'FTSE 100', group: 'europe' },
  { ticker: '^GDAXI', label: 'DAX', group: 'europe' },
  { ticker: 'BZ=F', label: 'Brent Crude', group: 'commodities' },
  { ticker: 'GC=F', label: 'Gold', group: 'commodities' },
  { ticker: 'INR=X', label: 'USD-INR', group: 'currency' },
  { ticker: 'DX-Y.NYB', label: 'Dollar Index (DXY)', group: 'currency' },
  { ticker: '^TNX', label: 'US 10Y Yield', group: 'rates' },
  { ticker: 'BTC-USD', label: 'Bitcoin (risk proxy)', group: 'crypto' },
  { ticker: '^NSEI', label: 'NIFTY 50', group: 'india' },
  { ticker: '^NSEBANK', label: 'BANK NIFTY', group: 'india' },
  { ticker: '^INDIAVIX', label: 'India VIX', group: 'india' },
];

return TICKERS.map((t) => ({ json: { ...t, source } }));
