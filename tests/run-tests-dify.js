#!/usr/bin/env node
'use strict';
// Test harness for the BUILT Dify DSL YAML: extracts each Code node's
// JavaScript from dify/*.yml, executes its main() against the shared
// fixtures, and — critically — asserts PARITY: the Dify engine must produce
// byte-identical analysis to the n8n engine on identical inputs (both are
// compiled from the same src/core modules; this proves the shims don't drift).

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const {
  DISCLAIMER, chartFixture, genDailyUptrend, genIntraday, straddleFixtures,
} = require('./fixtures');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; }
  else { failed++; console.error(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function section(title) { console.log(`\n== ${title}`); }

// ---------------------------------------------------------------- helpers --
const yamlCache = {};
function loadDify(file) {
  if (!yamlCache[file]) yamlCache[file] = yaml.load(fs.readFileSync(path.join(ROOT, 'dify', file), 'utf8'));
  return yamlCache[file];
}
function difyNodeByTitle(file, title) {
  const n = loadDify(file).workflow.graph.nodes.find((x) => x.data.title === title);
  if (!n) throw new Error(`node '${title}' not found in ${file}`);
  return n;
}
function difyMain(file, title) {
  const code = difyNodeByTitle(file, title).data.code;
  // eslint-disable-next-line no-new-func
  return new Function(`${code}\n;return main;`)();
}

// n8n side, for parity runs
const wfCache = {};
function n8nCode(wfFile, nodeName) {
  if (!wfCache[wfFile]) wfCache[wfFile] = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows', wfFile), 'utf8'));
  const n = wfCache[wfFile].nodes.find((x) => x.name === nodeName);
  if (!n) throw new Error(`node '${nodeName}' not found in ${wfFile}`);
  return n.parameters.jsCode;
}
function runN8n(code, { items = [{ json: {} }], nodes = {} } = {}) {
  const wrap = (its) => ({ first: () => its[0], all: () => its });
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`test stub has no data for node '${name}'`);
    return wrap(nodes[name]);
  };
  // eslint-disable-next-line no-new-func
  return new Function('$input', '$', code)(wrap(items), $);
}

function withFrozenClock(fn) {
  const realNow = Date.now;
  const fixed = realNow();
  Date.now = () => fixed;
  try { return fn(); } finally { Date.now = realNow; }
}

function stripVolatile(obj, keys) {
  const clone = JSON.parse(JSON.stringify(obj));
  const walk = (o) => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o && typeof o === 'object') {
      for (const k of Object.keys(o)) {
        if (keys.includes(k)) delete o[k];
        else walk(o[k]);
      }
    }
  };
  walk(clone);
  return clone;
}
const canon = (o) => JSON.stringify(o);

// ===========================================================================
section('Dify WF1: Normalize Input');
{
  const main = difyMain('01-stock-analysis-agent.yml', 'Normalize Input');
  let out = main({ symbol: 'reliance', exchange: null, capital: 500000, risk_percent: 1 });
  check('valid symbol accepted', out.status === 'ok', out.error);
  const cfg = JSON.parse(out.cfg_json);
  check('NSE suffix applied', cfg.yahooSymbol === 'RELIANCE.NS', cfg.yahooSymbol);
  check('risk amount computed', out.risk_amount === 5000, String(out.risk_amount));
  check('enc field urlencoded', out.yahoo_symbol_enc === 'RELIANCE.NS');

  out = main({ symbol: 'NIFTY' });
  check('index mapped + encoded', out.yahoo_symbol_enc === '%5ENSEI', out.yahoo_symbol_enc);

  out = main({ symbol: '' });
  check('missing symbol rejected', out.status === 'error' && /symbol/i.test(out.error));

  out = main({ symbol: 'INFY', risk_percent: 5 });
  check('risk clamped to Module 7 cap', JSON.parse(out.cfg_json).riskPercent === 2);
}

section('Dify WF1: Engine — happy path + n8n parity');
{
  const main = difyMain('01-stock-analysis-agent.yml', 'Compute Indicators & SMC');
  const daily = genDailyUptrend(250);
  const intra = genIntraday();
  const cfg = { valid: true, symbol: 'RELIANCE', exchange: 'NSE', yahooSymbol: 'RELIANCE.NS', capital: 500000, riskPercent: 1, riskAmount: 5000, warnings: [] };

  const { difyOut, n8nOut } = withFrozenClock(() => {
    const d = main({
      cfg_json: JSON.stringify(cfg),
      daily_body: JSON.stringify(chartFixture(daily)),
      intraday_body: JSON.stringify(chartFixture(intra)),
    });
    const n = runN8n(n8nCode('01-stock-analysis-agent.json', 'Compute Indicators & SMC'), {
      nodes: {
        'Normalize Input': [{ json: cfg }],
        'Fetch Daily OHLCV': [{ json: chartFixture(daily) }],
        'Fetch Intraday 15m': [{ json: chartFixture(intra) }],
      },
    })[0].json;
    return { difyOut: d, n8nOut: n };
  });

  check('status ok', difyOut.status === 'ok', difyOut.error);
  const summary = JSON.parse(difyOut.summary_json);
  check('regime detects uptrend', /uptrend/.test(summary.daily.regime), summary.daily.regime);
  check('vwap computed', Number.isFinite(summary.intraday15m.vwap));
  check('quote json extract matches', JSON.parse(difyOut.quote_json).price === summary.quote.price);

  const a = stripVolatile(summary, ['computedAt']);
  const b = stripVolatile(n8nOut, ['computedAt']);
  check('PARITY: Dify engine === n8n engine', canon(a) === canon(b));

  const bad = main({ cfg_json: JSON.stringify(cfg), daily_body: '<html>blocked</html>', intraday_body: '' });
  check('garbage daily data fails loud', bad.status === 'error' && /Yahoo/.test(bad.error));
}

section('Dify WF1: Parse News RSS + Assemble');
{
  const main = difyMain('01-stock-analysis-agent.yml', 'Parse News RSS');
  const xml = fs.readFileSync(path.join(__dirname, 'fixtures/news_rss.xml'), 'utf8');
  const out = JSON.parse(main({ body: xml }).news_json);
  check('3 headlines parsed', out.newsCount === 3, String(out.newsCount));
  check('CDATA decoded', out.news[0].title.includes('retail & Jio growth'), out.news[0].title);
  const empty = JSON.parse(main({ body: '<html>captcha</html>' }).news_json);
  check('non-RSS degrades gracefully', empty.newsAvailable === false);

  const asm = difyMain('01-stock-analysis-agent.yml', 'Assemble Report');
  const market = { instrument: { symbol: 'RELIANCE' }, quote: { price: 2500 }, daily: {}, intraday15m: null, risk: {} };
  const rep = JSON.parse(asm({
    cfg_json: JSON.stringify({ warnings: ['w1'] }),
    summary_json: JSON.stringify(market),
    news_json: JSON.stringify({ news: [{ title: 't' }] }),
    structure_text: '```json\n{"htf_bias":"bullish"}\n```',
    context_text: '{"sentiment":"neutral"}',
    plan_text: 'Analysis: {"stand_aside":true} — end.',
    audit_text: '{"verdict":"STAND_ASIDE_CONFIRMED"}',
  }).report_json);
  check('fenced JSON parsed', rep.agent_1_market_structure.htf_bias === 'bullish');
  check('verdict lifted from audit', rep.final_verdict === 'STAND_ASIDE_CONFIRMED', rep.final_verdict);
  check('exact disclaimer line', rep.disclaimer === DISCLAIMER);
  check('warnings propagated', rep.input_warnings[0] === 'w1');
}

// ===========================================================================
section('Dify WF2: Normalize + Compute + n8n parity');
{
  const norm = difyMain('02-straddle-920-dayplan.yml', 'Normalize Straddle Input');
  let out = norm({ index: null, capital: null, lots: null, sl_percent: null, margin_per_lot: null, event_day: null, events: null });
  check('defaults to NIFTY', out.status === 'ok' && out.index_out === 'NIFTY');
  check('index url-encoded', out.yahoo_symbol_enc === '%5ENSEI', out.yahoo_symbol_enc);

  out = norm({ index: 'FINNIFTY' });
  check('unsupported index rejected', out.status === 'error');

  out = norm({ index: 'NIFTY', events: 'RBI policy 10:00\nFed minutes tonight' });
  const cfgParsed = JSON.parse(out.cfg_json);
  check('events text split to list', cfgParsed.events.length === 2, JSON.stringify(cfgParsed.events));

  const comp = difyMain('02-straddle-920-dayplan.yml', 'Compute Straddle Plan');
  const { spotBars, vixBars, cfg, chain } = straddleFixtures();
  const spotResp = chartFixture(spotBars, { regularMarketPrice: 24983.4 });
  const vixResp = chartFixture(vixBars, { regularMarketPrice: 14.2 });

  const { difyPlan, n8nPlan } = withFrozenClock(() => {
    const d = comp({
      cfg_json: JSON.stringify(cfg),
      spot_body: JSON.stringify(spotResp),
      vix_body: JSON.stringify(vixResp),
      chain_body: JSON.stringify(chain),
    });
    const n = runN8n(n8nCode('02-straddle-920-dayplan.json', 'Compute Straddle Plan'), {
      nodes: {
        'Normalize Straddle Input': [{ json: cfg }],
        'Fetch Index Spot': [{ json: spotResp }],
        'Fetch India VIX': [{ json: vixResp }],
        'Fetch NSE Option Chain': [{ json: chain }],
      },
    })[0].json;
    return { difyPlan: JSON.parse(d.plan_json), n8nPlan: n };
  });

  check('ATM strike rounds to 25000', difyPlan.plan.atmStrike === 25000);
  check('leg SL = premium x 1.25', difyPlan.plan.legs.sellCall.stopLossLevel === 225 && difyPlan.plan.legs.sellPut.stopLossLevel === 212.5);
  check('PARITY: Dify straddle === n8n straddle', canon(stripVolatile(difyPlan, ['computedAt'])) === canon(stripVolatile(n8nPlan, ['computedAt'])));

  const blocked = comp({ cfg_json: JSON.stringify(cfg), spot_body: JSON.stringify(spotResp), vix_body: JSON.stringify(vixResp), chain_body: '<html>Access Denied</html>' });
  const bPlan = JSON.parse(blocked.plan_json);
  check('blocked chain -> formula mode', bPlan.plan.legs.sellCall.entryPremium === null && /terminal/.test(bPlan.plan.legs.premiumNote));

  const eventOut = comp({ cfg_json: JSON.stringify({ ...cfg, eventDay: true, events: ['RBI'] }), spot_body: JSON.stringify(spotResp), vix_body: JSON.stringify(vixResp), chain_body: '' });
  check('event day forces stand-aside', JSON.parse(eventOut.plan_json).verdictHint === 'STAND_ASIDE');

  const asm = difyMain('02-straddle-920-dayplan.yml', 'Assemble Straddle Plan');
  const rep = JSON.parse(asm({ plan_json: JSON.stringify({ verdictHint: 'RULES_SATISFIED_SO_FAR' }), officer_text: '{"verdict":"CONDITIONAL"}' }).report_json);
  check('officer verdict wins', rep.final_verdict === 'CONDITIONAL');
  check('exact disclaimer line', rep.disclaimer === DISCLAIMER);
}

// ===========================================================================
section('Dify WF3: Aggregate (both spark shapes) + Assemble');
{
  const agg = difyMain('03-premarket-ooda-brief.yml', 'Aggregate Global Data');
  const daily = genDailyUptrend(5);

  // shape A: { spark: { result: [ {symbol, response:[chart]} ] } }
  const chartRes = chartFixture(daily).chart.result[0];
  const shapeA = { spark: { result: [
    { symbol: '^GSPC', response: [chartRes] },
    { symbol: '^NSEI', response: [chartRes] },
  ] } };
  let out = JSON.parse(agg({ spark_body: JSON.stringify(shapeA) }).global_json);
  check('shape A: US row ok', out.markets.us && out.markets.us[0].ok === true, JSON.stringify(out.markets.us && out.markets.us[0]));
  check('shape A: missing feeds listed', out.unavailable.includes('Brent Crude'));
  check('source is api', out.source === 'api');

  // shape B: keyed object with flat close arrays
  const closes = daily.map((b) => b.c);
  const shapeB = {
    '^GSPC': { timestamp: daily.map((b) => b.t), close: closes, previousClose: closes[closes.length - 2] },
    'BZ=F': { timestamp: daily.map((b) => b.t), close: closes, chartPreviousClose: closes[closes.length - 2] },
  };
  out = JSON.parse(agg({ spark_body: JSON.stringify(shapeB) }).global_json);
  check('shape B: rows extracted', out.markets.us[0].ok === true && out.markets.commodities.find((r) => r.ticker === 'BZ=F').ok === true);
  check('shape B: change % computed', Number.isFinite(out.markets.us[0].changePct));

  out = JSON.parse(agg({ spark_body: 'garbage' }).global_json);
  check('garbage body -> all gaps', out.unavailable.length === 18, String(out.unavailable.length));

  const asm = difyMain('03-premarket-ooda-brief.yml', 'Assemble Brief');
  const rep = JSON.parse(asm({
    global_json: JSON.stringify({ markets: {}, unavailable: [], source: 'api' }),
    news_json: JSON.stringify({ news: [] }),
    brief_text: '{"risk_tone":"mixed"}',
  }).report_json);
  check('brief parsed', rep.ooda_brief.risk_tone === 'mixed');
  check('exact disclaimer line', rep.disclaimer === DISCLAIMER);
  check('scope note present', /Decide and Act/.test(rep.scope_note));
}

section('Dify: prompts and spark URL integrity');
{
  for (const [file, title, promptFile] of [
    ['01-stock-analysis-agent.yml', 'SMC Structure Analyst', 'smc_structure_analyst'],
    ['01-stock-analysis-agent.yml', 'Risk Manager Audit', 'risk_manager'],
    ['02-straddle-920-dayplan.yml', 'Straddle Risk Officer', 'straddle_risk_officer'],
    ['03-premarket-ooda-brief.yml', 'Pre-Market OODA Analyst', 'premarket_ooda_analyst'],
  ]) {
    const sys = difyNodeByTitle(file, title).data.prompt_template.find((p) => p.role === 'system').text;
    const src = fs.readFileSync(path.join(ROOT, 'src/prompts', `${promptFile}.md`), 'utf8');
    check(`${title} system prompt matches source`, sys === src);
  }

  const spark = difyNodeByTitle('03-premarket-ooda-brief.yml', 'Fetch Global Snapshot').data.url;
  const { evalCoreBinding } = require('../tools/sources');
  const tickers = evalCoreBinding('global_core.js', 'GLOBAL_TICKERS');
  check('spark URL carries all 18 tickers', tickers.every((t) => spark.includes(encodeURIComponent(t.ticker))), spark);
  check('18 instruments in shared table', tickers.length === 18);
}

// ===========================================================================
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
