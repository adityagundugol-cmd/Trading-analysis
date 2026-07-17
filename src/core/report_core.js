// ============================================================================
// SHARED: report assembly — agent-output JSON recovery + the three final
// report shapes. The mandated disclaimer line lives here, once.
// ============================================================================

const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

// Agents are instructed to return pure JSON; tolerate ```json fences or
// stray prose and fall back to raw text so the report never breaks.
function parseAgentJson(raw) {
  if (!raw) return { parsed: null, raw: raw === undefined ? null : raw };
  let text = String(raw).replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return { parsed: JSON.parse(text.slice(start, end + 1)), raw: null };
    } catch (e) { /* fall through */ }
  }
  return { parsed: null, raw: String(raw) };
}

function agentSection(r) { return r.parsed !== null ? r.parsed : { unparsed_text: r.raw }; }

function buildStockReport({ input, market, newsData, agentTexts }) {
  const structure = parseAgentJson(agentTexts.structure);
  const context = parseAgentJson(agentTexts.context);
  const plan = parseAgentJson(agentTexts.plan);
  const audit = parseAgentJson(agentTexts.audit);

  const verdict = (audit.parsed && (audit.parsed.verdict || audit.parsed.final_verdict))
    || (plan.parsed && plan.parsed.stand_aside ? 'STAND_ASIDE' : 'SEE_AUDIT');

  return {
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
    news_headlines: (newsData && newsData.news) || [],
    agent_1_market_structure: agentSection(structure),
    agent_2_news_context: agentSection(context),
    agent_3_trade_plan: agentSection(plan),
    agent_4_risk_audit: agentSection(audit),
    input_warnings: (input && input.warnings) || [],
    methodology_notes: [
      'Structure events use body-close BOS/CHoCH and 3-candle swings — course conventions (per 1.2/1.4), not market laws.',
      'All price levels are computed from Yahoo Finance OHLCV; the AI layer classifies and plans but never invents levels.',
      'No setup here has an audited track record; roughly 70-80% of retail derivative accounts lose money (regulatory disclosures).',
    ],
    disclaimer: DISCLAIMER,
  };
}

function buildStraddleReport({ plan, officerText }) {
  const officer = parseAgentJson(officerText);
  return {
    report_type: '9:20 short straddle day plan',
    generated_at: new Date().toISOString(),
    final_verdict: (officer.parsed && officer.parsed.verdict) || plan.verdictHint,
    computed_plan: plan,
    risk_officer_review: agentSection(officer),
    honest_caveats: [
      'This strategy\'s edge visibly decayed from 2023 onward as it became the most crowded retail algo trade in India; weight recent-years results far more than the 2019-2022 era.',
      'Win rate ~55-65% in multi-year backtests but average loss runs ~1.5-2.5x average win; the edge is thin and lives or dies on slippage and costs.',
      'The signature loss is the whipsaw double-stop day; it exceeds several winning days combined.',
      'Backtests routinely understate stop-loss slippage on fast moves.',
    ],
    disclaimer: DISCLAIMER,
  };
}

function buildBriefReport({ global_, newsData, briefText, source }) {
  const brief = parseAgentJson(briefText);
  return {
    report_type: 'Pre-market OODA brief (Observe + Orient only)',
    generated_at: new Date().toISOString(),
    source,
    observed_markets: global_.markets,
    observation_gaps: global_.unavailable,
    news_headlines: (newsData && newsData.news) || [],
    ooda_brief: agentSection(brief),
    scope_note: 'This brief stops at Orient by design. Decide and Act require instrument-level structure, levels, and risk inputs — use the stock-analysis workflow per symbol.',
    disclaimer: DISCLAIMER,
  };
}
