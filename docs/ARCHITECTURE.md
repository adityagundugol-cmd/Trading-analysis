# Architecture

## System overview

Three workflows — shipped for both **n8n** (`workflows/*.json`) and **Dify.ai** (`dify/*.yml`)
from one shared codebase — follow one design philosophy: **deterministic computation feeds
probabilistic classification**. Code nodes compute every number (indicators, structure, levels); AI agents only
classify, grade against the course's checklists, and assemble plans. A final risk agent audits and
can veto. This split exists because LLMs are unreliable at arithmetic and prone to inventing
plausible-looking price levels — so they are never asked to do either.

```
01 — Stock Analysis Agent
─────────────────────────
Webhook ─ Normalize Input ─ Input Valid? ──(no)── Respond 400
                                │(yes)
             Fetch Daily OHLCV (Yahoo, 1y/1d)
                                │
             Fetch Intraday 15m (Yahoo, 5d/15m)
                                │
             Compute Indicators & SMC  ◄── the deterministic engine
                                │
             Data Valid? ──(no)── Respond 502
                                │(yes)
             Fetch News RSS ─ Parse News RSS
                                │
             ① SMC Structure Analyst      (Gemini)
                                │
             ② News & Context Analyst     (Gemini)
                                │
             ③ Trade Plan Strategist      (Gemini)
                                │
             ④ Risk Manager Audit         (Gemini, veto power)
                                │
             Assemble Report ─ Respond 200
```

The agents run sequentially, each pulling upstream outputs via `$('Node Name')` expressions:
③ receives ① + ② + the raw computed data; ④ receives ③'s plan plus the computed data to re-verify
level provenance and sizing arithmetic independently.

```
02 — 9:20 Straddle Day Plan            03 — Pre-Market OODA Brief
───────────────────────────            ──────────────────────────
Webhook ─ Normalize ─ valid?           Cron 8:30 IST ─┐        Webhook ─┐
   Fetch Index Spot (Yahoo)            Source-Schedule┴─ Build Ticker List ─ Source-Webhook
   Fetch India VIX (Yahoo)                       Fetch Global Snapshot (per item, 18 tickers)
   Fetch NSE Option Chain (best effort)          Aggregate Global Data
   Compute Straddle Plan ─ valid?                Fetch/Parse News RSS
   Straddle Risk Officer (Gemini)                Pre-Market OODA Analyst (Gemini)
   Assemble ─ Respond                            Assemble ─ webhook? ─ Respond / NoOp
```

## Agent roster and knowledge partitioning

Each agent's system prompt embeds only the slice of the methodology it needs:

| Agent | Knowledge | Output contract |
|---|---|---|
| SMC Structure Analyst | Course modules 1–4 (structure, liquidity, zones, premium/discount), claim-tier discipline | JSON: bias, structure map, liquidity map, zone grades, 4.2 read |
| News & Context Analyst | OODA Observe/Orient, catalyst taxonomy, sector playbooks, event decoding | JSON: catalysts, priced-in check, sector read, `verify:` event flags |
| Trade Plan Strategist | All six Module-6 entry models with full criteria, confirmation stack, 3.6 placement, Module-7 sizing | JSON: per-model pass/fail, stand-aside or complete plan |
| Risk Manager | Module 7 (non-negotiable), audit checklist, level provenance rule | JSON: verdict (approve/correct/veto/stand-aside-confirmed), recomputed sizing |
| Straddle Risk Officer | The 9:20 straddle ruleset incl. honest decay/slippage numbers | JSON: verdict, checklist review, day-plan narrative, worst case |
| Pre-Market OODA Analyst | Observe/Orient only, data-gap discipline, no-trade-calls rule | JSON: observation brief, 4–6 sentence thesis, falsifiers |

Every prompt enforces: no invented levels, probabilistic language, tiered claims (verified
phenomenon / course convention / narrative), and the exact closing disclaimer.

## The deterministic engine (`src/nodes/wf1_compute_indicators.js`)

Implemented from the course's own conventions:

- **Swings**: 3-candle rule (1.2); 5-candle stricter filter for dealing-range anchors.
- **Structure walk** (1.4/1.5): iterates bars chronologically, confirming swings one bar late,
  emitting `BOS-bullish/bearish` (with trend) or `CHoCH-bullish/bearish` (against trend) only on
  **body closes** beyond the last confirmed swing — wick-throughs are ignored by construction,
  which is exactly the sweep-vs-break distinction (2.4). Tracks the protected high/low.
- **Liquidity pools** (2.3): equal highs/lows clustered at 0.2% tolerance, plus PDH/PDL in the
  quote block.
- **FVGs** (3.3): 3-candle non-overlap with mitigation tracking; fully-filled gaps are dropped
  (dead as fresh POIs per 3.4), touched ones marked `partially-mitigated`; distance-filtered so
  agents only see actionable gaps.
- **Dealing range** (4.1): anchored on the latest major swings, extended to the live extreme of
  the current leg, position clamped [0,1], premium/discount zone, and the 38.2/50/61.8/78.6
  retracement ladder of the impulse.
- **S/R zones**: swing-price clustering at 0.6% tolerance ranked by touches — zones, not lines.
- **Classical stack**: EMA 20/50 daily and 9/20/50 on 15m, Wilder RSI(14) and ATR(14), MACD
  (12/26/9), session VWAP with slope, opening range, gap %, volume vs 20-day average.

Failure semantics: any unusable upstream response yields `{valid:false, error}` routed by an If
node to an HTTP 4xx/5xx JSON response — the webhook never hangs and never returns a half-report.
HTTP nodes run with `neverError` + retry so transient feed failures degrade (news, VIX, chain)
instead of aborting; only missing *price* data is fatal, because everything downstream depends
on it.

## Shared-core build system (one engine, two platforms)

All analysis logic lives once, in `src/core/`:

| Module | Contents |
|---|---|
| `chart_core.js` | Yahoo v8 chart parsing, rounding, IST date math |
| `market_core.js` | the indicator & SMC engine (`computeMarketSummary`) |
| `normalize_core.js` | stock-request validation, index mapping, Module-7 risk clamps |
| `straddle_normalize_core.js` | contract constants + straddle input validation |
| `straddle_compute_core.js` | ATM/expiry/SL/margin math + rule checklist (`computeStraddlePlan`) |
| `news_core.js` | Google News RSS parsing |
| `global_core.js` | `GLOBAL_TICKERS` table + global-scan row extraction/grouping |
| `report_core.js` | agent-JSON recovery, the three report shapes, the disclaimer line |

Platform payloads are thin **shims** that `// @include` core files and adapt I/O:

- `src/nodes/*.js` (n8n): read upstream data via `$('Node Name')`, return `[{json}]`.
- `src/dify_nodes/*.js` (Dify): define `function main({inputs})` over HTTP body strings and
  return flat objects with `*_json` string fields (Dify code-node outputs are schema-declared
  and depth-limited, and its sandbox has no network access — serialization keeps outputs flat
  and all HTTP in HTTP-Request nodes).

`tools/sources.js` performs single-level `@include` expansion for both builds. The Dify test
suite closes the loop with **parity assertions**: the engine payload extracted from the built
YAML and the one from the built JSON must produce byte-identical output on identical fixtures.

## n8n build

Hand-writing hundreds of lines of JS and prompt text inside JSON string literals is an escaping
minefield, so the importable JSONs are compiled:

- `src/workflows/*.js` declare graphs with factory helpers (`lib.js`) pinning node
  `type`/`typeVersion` conventions in one place.
- `tools/build.js` injects the expanded shim sources as `jsCode` and `src/prompts/*.md` as system
  messages, and assigns **content-stable node IDs** (sha1 of workflow+node name) so rebuilds diff
  cleanly.
- `tools/validate.js` enforces: parseable JSON, unique names/ids, all connection endpoints exist,
  every `$('Name')` expression resolves to a real node, every agent has an `ai_languageModel`
  connection, all functional nodes are reachable from a trigger, Code payloads compile, and
  response-mode webhooks have respond nodes.
- `tests/run-tests.js` (91 assertions) extracts the **shipped** `jsCode` from the built
  artifacts and executes it with stubbed `$input`/`$` against Yahoo-schema fixtures: exact-value
  checks (RSI=100 on monotonic rise, ATR on constant range, FVG bounds, equal-high pools, ATM
  strike rounding, leg SL = premium×1.25, breakevens, PCR), behavioral checks (structure walk
  finds BOS in a zig-zag uptrend, garbage data fails loud, event day forces stand-aside), and
  parser robustness (fenced/prose-wrapped/broken agent JSON).

Pinned node versions: `webhook@2`, `httpRequest@4.2`, `code@2`, `if@2.2`, `respondToWebhook@1.1`,
`scheduleTrigger@1.2`, `@n8n/n8n-nodes-langchain.agent@1.7`, `lmChatGoogleGemini@1` — all long-
supported by n8n 1.x; newer n8n keeps loading older typeVersions.

## Dify build

- `src/dify_workflows/*.js` declare React-Flow-style graphs (nodes + edges) via `lib.js`
  factories; `tools/build_dify.js` emits DSL **version 0.3.0** YAML with `js-yaml` (dev-only
  dependency — the shipped YAML is standalone).
- Graph shape per app: `start` (typed form inputs replace n8n's webhook body) → `code` normalize
  → `if-else` on `status == "ok"` (error branch to a dedicated `end` returning
  `{status, error}`) → `http-request` fetches (with `default-value` error strategy + retries so
  transient feed failures degrade) → `code` engine → sequential `llm` nodes (provider
  `langgenius/gemini/google`, `gemini-2.5-flash`; swap in any provider after import) → `code`
  assemble → `end` returning `report` + `verdict`.
- Differences from the n8n port, by platform constraint:
  - **No cron trigger** — app 03 is API-invoked; schedule it externally.
  - **No per-item fan-out** at n8n's Merge/item level — app 03 fetches all 18 instruments in one
    Yahoo `spark` call; the aggregator handles both known spark response shapes.
  - **Sandboxed code nodes** (no network, declared outputs, depth limits) — shims serialize
    nested results into `*_json` string outputs which LLM prompts reference as
    `{{#node.var#}}` templates.
- `tools/validate_dify.js` enforces: parseable YAML, app/graph invariants, unique node ids, edge
  endpoints + `true/false` branch completeness, every `value_selector` and `{{#id.var#}}`
  reference resolving to a real node output, code nodes compiling and defining `main()`, LLM
  nodes carrying system+user prompts, and full reachability from `start`.
- `tests/run-tests-dify.js` (46 assertions) extracts code from the built YAML and runs it on the
  shared fixtures, asserting behavior AND **byte-parity with the n8n engine** (clock frozen,
  volatile timestamps stripped), plus prompt-source integrity and spark-URL completeness.

## Extension points

- **Delivery**: replace `End - Scheduled Run` (03) with Telegram/Slack/Gmail; do the same after
  `Assemble Report` (01) for push delivery.
- **Data**: swap the Yahoo HTTP nodes for a broker feed (Kite/Upstox) — keep the output shape
  `{chart:{result:[{meta,timestamp,indicators}]}}` or adapt `parseChart()` in one place.
- **Models**: change `modelName` per Gemini node, or replace the model nodes with any other
  n8n chat-model node — the `ai_languageModel` connection is provider-agnostic.
- **Watchlist scanning**: front 01 with a Split-In-Batches loop over a symbol list to build the
  OODA watchlist table.
