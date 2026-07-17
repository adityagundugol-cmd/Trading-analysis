# Trading Analysis — Multi-Agent Suite for n8n and Dify.ai (NSE/BSE)

An AI-powered, rules-based analysis system for Indian markets, built on Smart Money Concepts
(SMC), the OODA decision loop, and the classic 9:20 short-straddle ruleset — shipped for **two
platforms** from one shared codebase:

- **n8n**: three importable JSON workflows in [`workflows/`](workflows/)
- **Dify.ai**: three importable DSL YAML apps in [`dify/`](dify/)

Both ports compile from the same `src/core/` engine modules and the same agent prompts, and the
test suite proves their computed analysis is byte-identical on the same inputs.

> **Read this first.** This system is educational decision-support, not a signal service and not
> financial advice. No setup here has an audited track record. Regulatory disclosures show roughly
> 70–80% of retail derivative accounts lose money. Every report the system produces ends with:
> *"Educational scenario only — not financial advice. Back-test before risking capital."*

## The three workflows

| Workflow | What it does | n8n trigger | Dify trigger |
|---|---|---|---|
| **01 Stock Analysis Agent** | Full multi-agent analysis of any NSE/BSE stock or index: market data → deterministic indicator & SMC engine → news → 4 sequential AI agents → structured JSON report | `POST /webhook/analyze-stock` | Run app / workflow API with `inputs` |
| **02 Straddle 9:20 Day Plan** | 9:20 ATM short-straddle rules engine: ATM strike, expiry/DTE, leg-wise SL math, breakevens, margin, event-day/VIX/gap checklist, AI risk-officer audit | `POST /webhook/straddle-920` | Run app / workflow API with `inputs` |
| **03 Pre-Market OODA Brief** | Pre-market OODA brief: 18-instrument global scan (US/Asia/Europe/commodities/USD-INR/VIX) + India news → Observe/Orient brief with **no trade calls** | Cron 08:30 IST Mon–Fri + webhook | Workflow API (schedule externally — Dify has no cron) |

## Quick start — Dify.ai

1. **Import**: Dify Studio → *Create App → Import DSL file* → pick each YAML in [`dify/`](dify/)
   (DSL version 0.3.0, built for Dify 1.x).
2. **Model**: the LLM nodes reference **Google Gemini** (`gemini-2.5-flash`). If Dify flags the
   model on import, install the Gemini plugin from the Marketplace, add your
   [aistudio.google.com](https://aistudio.google.com) API key under *Settings → Model Provider*,
   then open each LLM node and reselect the model (four nodes in app 01, one each in 02 and 03).
3. **Run**: from the app UI (fill the form fields), or over the API:

```bash
curl -X POST "https://api.dify.ai/v1/workflows/run" \
  -H "Authorization: Bearer YOUR-APP-API-KEY" \
  -H "Content-Type: application/json" \
  -d '{"inputs": {"symbol": "RELIANCE", "exchange": "NSE", "capital": 500000, "risk_percent": 1},
       "response_mode": "blocking", "user": "trader-1"}'
```

The structured report is in `data.outputs.report` (JSON string) with a top-level `verdict`.
Error paths end at dedicated End nodes returning `{status: "error", error: "..."}`.

Platform notes for Dify:
- **No cron trigger exists in Dify** — for the daily pre-market brief, point any external
  scheduler (cron, GitHub Actions, or n8n itself) at app 03's workflow-run API at 08:30 IST.
- Dify Code nodes run in a sandbox **without network access**, so all HTTP happens in
  HTTP-Request nodes; feed failures degrade gracefully (default-value error strategy) instead of
  killing the run.
- App 03 fetches all 18 global instruments in **one** Yahoo spark call (both known response
  shapes of that endpoint are handled).

## Quick start — n8n

1. **Import**: n8n → *Workflows → Import from file* → pick each JSON in [`workflows/`](workflows/).
2. **Gemini credential**: create a free API key at [aistudio.google.com](https://aistudio.google.com),
   then open any Gemini model node → *Credential* → create a **Google Gemini(PaLM) Api** credential
   and assign it to **every** Gemini node (four in workflow 01, one each in 02 and 03).
3. **Activate** each workflow. No other credentials are needed — market data comes from Yahoo
   Finance's public chart API (keyless) and Google News RSS.

### Analyze a stock

```bash
curl -X POST "https://YOUR-N8N/webhook/analyze-stock" \
  -H "Content-Type: application/json" \
  -d '{"symbol": "RELIANCE", "exchange": "NSE", "capital": 500000, "risk_percent": 1}'
```

- `symbol` — NSE/BSE ticker (`RELIANCE`, `TCS`, `M&M`, `BAJAJ-AUTO`) or an index: `NIFTY`,
  `BANKNIFTY`, `SENSEX`. BSE listings: add `"exchange": "BSE"`.
- `capital` (default 100000) and `risk_percent` (default 1, hard-capped at 2 per Module 7) drive
  the position-sizing arithmetic.

The response is a structured JSON report: snapshot, computed technicals (EMA/RSI/MACD/VWAP/ATR,
swing structure, body-close BOS/CHoCH events, liquidity pools, unmitigated FVGs, premium/discount
dealing range, S/R zones), news headlines, then four agent sections — structural read, news/context
read, a trade-plan check against **all six** Module-6 entry models, and a Module-7 risk audit with
veto power. **"No qualifying setup — stand aside" is a first-class, correct output**; the system is
built to say it most of the time.

### 9:20 straddle day plan

```bash
curl -X POST "https://YOUR-N8N/webhook/straddle-920" \
  -H "Content-Type: application/json" \
  -d '{"index": "NIFTY", "capital": 200000, "lots": 1, "sl_percent": 25, "event_day": false, "events": []}'
```

Flag event days yourself (`"event_day": true` or `"events": ["RBI policy 10:00"]`) — the workflow
has no economic-calendar feed and says so; unflagged event risk is reported as UNVERIFIED, and any
flagged event forces STAND_ASIDE per the ruleset. NSE option-chain premiums are fetched best-effort;
when the endpoint is blocked (common from cloud servers) the plan ships the SL *formulas* to apply
to premiums you read from your terminal at 9:20 — it never fabricates premiums.

### Pre-market brief

Runs by itself at 08:30 IST Mon–Fri. Scheduled runs end at the `End - Scheduled Run` node —
replace that NoOp with a Telegram/Slack/Gmail node to get the brief delivered. On-demand:

```bash
curl -X POST "https://YOUR-N8N/webhook/premarket-brief" -H "Content-Type: application/json" -d '{}'
```

## Design: the AI never invents a price level

Every number the agents reason about — swings, structure events, liquidity pools, FVGs, dealing
range, S/R zones, indicators — is computed deterministically in Code nodes from raw Yahoo OHLCV
*before* any model is called. The agents classify, grade against the course checklists, and plan;
level provenance is then re-audited by the final risk agent, which vetoes any plan citing a level
that is not in the computed data. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full
pipeline, agent roster, and design decisions.

## Configuration knobs

| What | Where |
|---|---|
| AI model (default `gemini-2.5-flash`) | each Gemini node → `modelName` (e.g. `models/gemini-2.5-pro` for deeper reasoning) |
| Straddle SL % / lots / margin estimate | request body (`sl_percent`, `lots`, `margin_per_lot`) |
| Lot sizes, strike steps, expiry weekday | constants at the top of **Normalize Straddle Input** — ⚠️ these change by exchange circular; verify before relying on them (assumed: NIFTY weekly Tue / lot 75 / step 50; BANKNIFTY monthly / lot 35 / step 100) |
| Brief schedule (default 08:30 IST) | n8n: **Schedule 8:30 IST** node, cron `0 3 * * 1-5` (UTC); Dify: external scheduler |
| Global scan instruments | `GLOBAL_TICKERS` in `src/core/global_core.js` (n8n: **Build Ticker List** node; Dify: baked into the aggregate node + spark URL — rebuild after editing) |
| Webhook auth | n8n: add Header Auth on the webhook nodes; Dify: workflow API keys are per-app |

## Development

The n8n JSONs and Dify YAMLs are **compiled artifacts** with one shared engine:

```
src/core/            shared logic: indicator & SMC engine, straddle math, news
                     parser, global scan, report assembly (single source of truth)
src/nodes/           n8n Code-node shims (@include core files + n8n I/O)
src/dify_nodes/      Dify Code-node shims (@include core files + main() I/O)
src/prompts/         agent system prompts, shared verbatim by both platforms
src/workflows/       n8n graph definitions        -> tools/build.js      -> workflows/*.json
src/dify_workflows/  Dify DSL graph definitions   -> tools/build_dify.js -> dify/*.yml
tools/validate.js        structural validation of the built n8n JSON
tools/validate_dify.js   structural validation of the built Dify YAML
tests/run-tests.js       91 assertions against the shipped n8n payloads
tests/run-tests-dify.js  46 assertions against the shipped Dify payloads,
                         including PARITY checks (Dify output === n8n output)
```

```bash
npm install   # dev-only dependency (js-yaml) for building/testing; artifacts need nothing
npm test      # build both platforms + validate + 137 assertions (Node >= 18)
```

Edit sources, run `npm test`, commit sources and the rebuilt artifacts together.

## Known limitations (honest list)

- **Yahoo Finance** is an unofficial, keyless API: quotes are ~15 min delayed, and it can throttle
  or change without notice. For live trading decisions you need exchange-licensed data.
- **NSE option chain** requires cookies and blocks most datacenter IPs; the straddle workflow
  degrades to formula mode rather than guessing.
- **No economic calendar feed**: event-day detection relies on caller flags and news headlines;
  unverified event risk is always labeled as such.
- **Body-close BOS, 3-candle swings, fib levels are methodology conventions**, not market laws —
  valuable only when applied consistently. The "smart money" framing is a mental model; the
  verifiable core is that price gravitates to where resting orders cluster.
- **LLM outputs vary**: agents are instructed to return strict JSON and the assemblers tolerate
  deviations, but classification quality depends on the model; audit anything before acting on it.
- The 9:20 straddle's publicly known edge **decayed visibly from 2023 onward** as the trade got
  crowded, and 2024–25 SEBI changes altered its economics. Weight recent years far more.

---

*Educational scenario only — not financial advice. Back-test before risking capital.*
