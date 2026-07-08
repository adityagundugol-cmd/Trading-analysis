// Assemble the pre-market OODA brief response.
// Pulls: 'Aggregate Global Data', 'Parse News RSS', 'Pre-Market OODA Analyst'

const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

const global_ = $('Aggregate Global Data').first().json;
const newsData = (() => { try { return $('Parse News RSS').first().json; } catch (e) { return { news: [] }; } })();

let brief = null, briefRaw = null;
try {
  const out = $('Pre-Market OODA Analyst').first().json.output;
  briefRaw = typeof out === 'string' ? out.trim() : JSON.stringify(out);
  let text = briefRaw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s !== -1 && e > s) brief = JSON.parse(text.slice(s, e + 1));
} catch (err) { /* keep raw */ }

return [{
  json: {
    report_type: 'Pre-market OODA brief (Observe + Orient only)',
    generated_at: new Date().toISOString(),
    source: global_.source,
    observed_markets: global_.markets,
    observation_gaps: global_.unavailable,
    news_headlines: newsData.news || [],
    ooda_brief: brief !== null ? brief : { unparsed_text: briefRaw },
    scope_note: 'This brief stops at Orient by design. Decide and Act require instrument-level structure, levels, and risk inputs — use the stock-analysis workflow per symbol.',
    disclaimer: DISCLAIMER,
  },
}];
