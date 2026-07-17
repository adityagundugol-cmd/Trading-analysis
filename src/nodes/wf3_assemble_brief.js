// n8n shim: assemble the pre-market OODA brief response.
// Pulls: 'Aggregate Global Data', 'Parse News RSS', 'Pre-Market OODA Analyst'
// @include core/report_core.js

const global_ = $('Aggregate Global Data').first().json;
const newsData = (() => { try { return $('Parse News RSS').first().json; } catch (e) { return { news: [] }; } })();

const briefOut = (() => {
  try {
    const out = $('Pre-Market OODA Analyst').first().json.output;
    return typeof out === 'string' ? out.trim() : JSON.stringify(out);
  } catch (e) { return null; }
})();

return [{ json: buildBriefReport({ global_, newsData, briefText: briefOut, source: global_.source }) }];
