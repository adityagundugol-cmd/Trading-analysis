// Assemble the straddle day-plan response.
// Pulls: 'Compute Straddle Plan', 'Straddle Risk Officer'

const DISCLAIMER = 'Educational scenario only — not financial advice. Back-test before risking capital.';

const plan = $('Compute Straddle Plan').first().json;

let officer = null, officerRaw = null;
try {
  const out = $('Straddle Risk Officer').first().json.output;
  officerRaw = typeof out === 'string' ? out.trim() : JSON.stringify(out);
  let text = officerRaw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s !== -1 && e > s) officer = JSON.parse(text.slice(s, e + 1));
} catch (err) { /* keep raw */ }

return [{
  json: {
    report_type: '9:20 short straddle day plan',
    generated_at: new Date().toISOString(),
    final_verdict: (officer && officer.verdict) || plan.verdictHint,
    computed_plan: plan,
    risk_officer_review: officer !== null ? officer : { unparsed_text: officerRaw },
    honest_caveats: [
      'This strategy\'s edge visibly decayed from 2023 onward as it became the most crowded retail algo trade in India; weight recent-years results far more than the 2019-2022 era.',
      'Win rate ~55-65% in multi-year backtests but average loss runs ~1.5-2.5x average win; the edge is thin and lives or dies on slippage and costs.',
      'The signature loss is the whipsaw double-stop day; it exceeds several winning days combined.',
      'Backtests routinely understate stop-loss slippage on fast moves.',
    ],
    disclaimer: DISCLAIMER,
  },
}];
