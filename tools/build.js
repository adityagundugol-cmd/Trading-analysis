#!/usr/bin/env node
'use strict';
// Compiles src/workflows/*.js + src/nodes/*.js + src/prompts/*.md into
// importable n8n workflow JSON under workflows/.
// Node IDs are content-stable (sha1 of workflow+node name) so rebuilds
// produce clean diffs.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'workflows');

const readNode = (name) => fs.readFileSync(path.join(ROOT, 'src/nodes', `${name}.js`), 'utf8');
const readPrompt = (name) => fs.readFileSync(path.join(ROOT, 'src/prompts', `${name}.md`), 'utf8');

function stableId(seed) {
  const h = crypto.createHash('sha1').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const DEFS = ['stock-analysis', 'straddle-920', 'premarket-brief'];

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const def of DEFS) {
  const build = require(path.join(ROOT, 'src/workflows', `${def}.js`));
  const { filename, name, nodes, connections } = build({ node: readNode, prompt: readPrompt });

  for (const n of nodes) {
    n.id = stableId(`${filename}:${n.name}`);
    if (n.type === 'n8n-nodes-base.webhook') n.webhookId = stableId(`${filename}:webhook:${n.name}`);
  }

  const workflow = {
    name,
    nodes,
    connections,
    active: false,
    settings: { executionOrder: 'v1' },
    pinData: {},
    meta: { templateCredsSetupCompleted: false },
  };

  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, JSON.stringify(workflow, null, 2) + '\n');
  console.log(`built ${path.relative(ROOT, outPath)} (${nodes.length} nodes)`);
}
