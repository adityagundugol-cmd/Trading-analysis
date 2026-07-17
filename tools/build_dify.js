#!/usr/bin/env node
'use strict';
// Compiles src/dify_workflows/*.js + src/dify_nodes/*.js + src/prompts/*.md
// into importable Dify DSL YAML under dify/. Emission uses js-yaml so block
// scalars, quoting and escaping are handled by a battle-tested serializer.

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { readDifyNodeSource, readPrompt, evalCoreBinding, ROOT } = require('./sources');

const OUT_DIR = path.join(ROOT, 'dify');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Precompute the multi-symbol Yahoo spark URL from the shared ticker table so
// the instrument list has a single source of truth.
const tickers = evalCoreBinding('global_core.js', 'GLOBAL_TICKERS');
const sparkUrl = 'https://query1.finance.yahoo.com/v8/finance/spark?symbols='
  + tickers.map((t) => encodeURIComponent(t.ticker)).join(',')
  + '&range=5d&interval=1d';

const DEFS = ['stock-analysis', 'straddle-920', 'premarket-brief'];

for (const def of DEFS) {
  const build = require(path.join(ROOT, 'src/dify_workflows', `${def}.js`));
  const { filename, doc } = build({ difyNode: readDifyNodeSource, prompt: readPrompt, sparkUrl });
  const out = yaml.dump(doc, { lineWidth: -1, noRefs: true, quotingType: "'" });
  fs.writeFileSync(path.join(OUT_DIR, filename), out);
  console.log(`built dify/${filename} (${doc.workflow.graph.nodes.length} nodes)`);
}
