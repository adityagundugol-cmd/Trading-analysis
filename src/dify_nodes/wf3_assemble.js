// Dify Code node (JavaScript): assemble the pre-market OODA brief response.
// @include core/report_core.js

function main({ global_json, news_json, brief_text }) {
  const parse = (s, fallback) => { try { return JSON.parse(s); } catch (e) { return fallback; } };
  const global_ = parse(global_json, { markets: {}, unavailable: [], source: 'api' });
  const report = buildBriefReport({
    global_,
    newsData: parse(news_json, { news: [] }),
    briefText: brief_text,
    source: global_.source || 'api',
  });
  return { report_json: JSON.stringify(report, null, 2) };
}
