// n8n shim: emit one item per instrument for the global pre-market scan.
// The downstream HTTP node executes once per item ({{ $json.ticker }}).
// @include core/global_core.js

const source = $input.first().json.source || 'unknown';
return GLOBAL_TICKERS.map((t) => ({ json: { ...t, source } }));
