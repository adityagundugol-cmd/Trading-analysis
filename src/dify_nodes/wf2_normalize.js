// Dify Code node (JavaScript): normalize the 9:20 straddle inputs.
// `events` arrives as free text; split on newlines/commas/semicolons.
// @include core/straddle_normalize_core.js

function main({ index, capital, lots, sl_percent, margin_per_lot, event_day, events }) {
  const eventList = String(events || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  const cfg = normalizeStraddleInput({
    index, capital, lots, sl_percent, margin_per_lot,
    event_day, events: eventList,
  });
  return {
    status: cfg.valid ? 'ok' : 'error',
    error: cfg.valid ? '' : cfg.error,
    cfg_json: JSON.stringify(cfg),
    index_out: cfg.index || '',
    yahoo_symbol_enc: cfg.valid ? encodeURIComponent(cfg.contract.yahoo) : '',
  };
}
