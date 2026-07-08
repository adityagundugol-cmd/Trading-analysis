// Assemble the final structured report from every upstream stage.
// Pulls: 'Normalize Input', 'Compute Indicators & SMC', 'Parse News RSS',
//        'SMC Structure Analyst', 'News & Context Analyst',
//        'Trade Plan Strategist', 'Risk Manager Audit'

const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

function agentOutput(nodeName) {
  try {
    const out = $(nodeName).first().json.output;
    return typeof out === 'string' ? out.trim() : JSON.stringify(out);
  } catch (e) {
    return null;
  }
}

// Agents are instructed to return pure JSON; tolerate ```json fences or
// stray prose and fall back to raw text so the report never breaks.
function parseAgentJson(raw) {
  if (!raw) return { parsed: null, raw };
  let text = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return { parsed: JSON.parse(text.slice(start, end + 1)), raw: null };
    } catch (e) { /* fall through */ }
  }
  return { parsed: null, raw };
}

const input = $('Normalize Input').first().json;
const market = $('Compute Indicators & SMC').first().json;
const newsData = (() => { try { return $('Parse News RSS').first().json; } catch (e) { return { newsAvailable: false, news: [] }; } })();

const structure = parseAgentJson(agentOutput('SMC Structure Analyst'));
const context = parseAgentJson(agentOutput('News & Context Analyst'));
const plan = parseAgentJson(agentOutput('Trade Plan Strategist'));
const audit = parseAgentJson(agentOutput('Risk Manager Audit'));

const section = (r) => (r.parsed !== null ? r.parsed : { unparsed_text: r.raw });

const verdict = (audit.parsed && (audit.parsed.verdict || audit.parsed.final_verdict))
  || (plan.parsed && plan.parsed.stand_aside ? 'STAND_ASIDE' : 'SEE_AUDIT');

const report = {
  report_type: 'SMC + OODA multi-agent stock analysis',
  generated_at: new Date().toISOString(),
  instrument: market.instrument,
  final_verdict: verdict,
  snapshot: market.quote,
  computed_technicals: {
    daily: market.daily,
    intraday15m: market.intraday15m,
    risk_inputs: market.risk,
  },
  news_headlines: newsData.news || [],
  agent_1_market_structure: section(structure),
  agent_2_news_context: section(context),
  agent_3_trade_plan: section(plan),
  agent_4_risk_audit: section(audit),
  input_warnings: input.warnings || [],
  methodology_notes: [
    'Structure events use body-close BOS/CHoCH and 3-candle swings — course conventions (per 1.2/1.4), not market laws.',
    'All price levels are computed from Yahoo Finance OHLCV; the AI layer classifies and plans but never invents levels.',
    'No setup here has an audited track record; roughly 70-80% of retail derivative accounts lose money (regulatory disclosures).',
  ],
  disclaimer: DISCLAIMER,
};

return [{ json: report }];
