// ============================================================================
// SHARED: Google News RSS parsing.
// parseNewsRss(xml) -> { newsAvailable, newsCount, news[], note }
// Degrades to an empty list on any failure so pipelines never die because
// news is unavailable.
// ============================================================================

function parseNewsRss(xml) {
  const input = typeof xml === 'string' ? xml : '';

  const decode = (s) => s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCodePoint(Number(d)); } catch (e) { return m; } })
    .replace(/\s+/g, ' ').trim();

  const news = [];
  if (input.includes('<item>')) {
    const items = input.split('<item>').slice(1);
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

  return {
    newsAvailable: news.length > 0,
    newsCount: news.length,
    news,
    note: news.length ? 'Headlines from Google News RSS (India edition). Verify materially against official NSE/BSE filings before acting.' : 'News feed unavailable or empty for this query; analysis proceeds on price data alone.',
  };
}
