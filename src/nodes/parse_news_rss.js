// n8n shim: parse the Google News RSS payload fetched by 'Fetch News RSS'
// (raw XML string in json.data, responseFormat: text).
// @include core/news_core.js

const item = $input.first().json;
return [{ json: parseNewsRss(typeof item.data === 'string' ? item.data : '') }];
