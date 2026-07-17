// Dify Code node (JavaScript): parse a Google News RSS body into headlines.
// @include core/news_core.js

function main({ body }) {
  return { news_json: JSON.stringify(parseNewsRss(typeof body === 'string' ? body : '')) };
}
