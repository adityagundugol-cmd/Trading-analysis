// Parse a Google News RSS payload (XML string) into a compact headline list.
// Upstream node must be named 'Fetch News RSS' and return the raw XML in
// json.data (responseFormat: text). Degrades to an empty list on any failure
// so the pipeline never dies because news is unavailable.

const item = $input.first().json;
const xml = typeof item.data === 'string' ? item.data : '';

const decode = (s) => s
  .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
  .replace(/\s+/g, ' ').trim();

const news = [];
if (xml.includes('<item>')) {
  const items = xml.split('<item>').slice(1);
  for (const block of items) {
    const grab = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
      return m ? decode(m[1]) : null;
    };
    const title = grab('title');
    if (!title) continue;
    news.push({
      title,
      source: grab('source'),
      publishedAt: grab('pubDate'),
    });
    if (news.length >= 12) break;
  }
}

return [{
  json: {
    newsAvailable: news.length > 0,
    newsCount: news.length,
    news,
    note: news.length ? 'Headlines from Google News RSS (India edition). Verify materially against official NSE/BSE filings before acting.' : 'News feed unavailable or empty for this query; analysis proceeds on price data alone.',
  },
}];
