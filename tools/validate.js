#!/usr/bin/env node
'use strict';
// Structural validation of the built n8n workflow JSON.
// Fails the build on: broken connection references, duplicate node names/ids,
// syntax errors inside Code-node payloads, $('Node') expressions pointing at
// nonexistent nodes, agents without a language model, or webhooks configured
// for a response node that cannot reach one.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'workflows');

let failures = 0;
const fail = (file, msg) => { failures++; console.error(`FAIL ${file}: ${msg}`); };

const files = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.json'));
if (files.length === 0) { console.error('No built workflows found. Run tools/build.js first.'); process.exit(1); }

for (const file of files) {
  const failuresBefore = failures;
  const raw = fs.readFileSync(path.join(OUT_DIR, file), 'utf8');
  let wf;
  try { wf = JSON.parse(raw); } catch (e) { fail(file, `invalid JSON: ${e.message}`); continue; }

  for (const key of ['name', 'nodes', 'connections', 'settings']) {
    if (!(key in wf)) fail(file, `missing top-level key '${key}'`);
  }
  if (!Array.isArray(wf.nodes) || wf.nodes.length === 0) { fail(file, 'no nodes'); continue; }

  const names = new Set();
  const ids = new Set();
  for (const n of wf.nodes) {
    for (const key of ['id', 'name', 'type', 'typeVersion', 'position', 'parameters']) {
      if (n[key] === undefined) fail(file, `node '${n.name || '?'}' missing '${key}'`);
    }
    if (names.has(n.name)) fail(file, `duplicate node name '${n.name}'`);
    if (ids.has(n.id)) fail(file, `duplicate node id '${n.id}'`);
    names.add(n.name); ids.add(n.id);
    if (!Array.isArray(n.position) || n.position.length !== 2) fail(file, `node '${n.name}' has bad position`);

    if (n.type === 'n8n-nodes-base.code') {
      try {
        // eslint-disable-next-line no-new-func
        new Function('$input', '$', 'DateTime', n.parameters.jsCode);
      } catch (e) {
        fail(file, `Code node '${n.name}' has a syntax error: ${e.message}`);
      }
    }
  }

  // connection references
  for (const [from, byType] of Object.entries(wf.connections)) {
    if (!names.has(from)) fail(file, `connections reference unknown source node '${from}'`);
    for (const [connType, outputs] of Object.entries(byType)) {
      for (const output of outputs) {
        for (const target of output) {
          if (!names.has(target.node)) fail(file, `'${from}' (${connType}) targets unknown node '${target.node}'`);
        }
      }
    }
  }

  // $('Node Name') expression references must resolve
  const exprRefs = [...raw.matchAll(/\$\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
  for (const ref of new Set(exprRefs)) {
    if (!names.has(ref)) fail(file, `expression references unknown node '${ref}'`);
  }

  // every agent needs a language model connection
  const agents = wf.nodes.filter((n) => n.type === '@n8n/n8n-nodes-langchain.agent').map((n) => n.name);
  const modelTargets = new Set();
  for (const byType of Object.values(wf.connections)) {
    for (const output of byType.ai_languageModel || []) {
      for (const t of output) modelTargets.add(t.node);
    }
  }
  for (const a of agents) {
    if (!modelTargets.has(a)) fail(file, `agent '${a}' has no ai_languageModel connection`);
  }

  // main-connection reachability from triggers
  const triggerTypes = new Set(['n8n-nodes-base.webhook', 'n8n-nodes-base.scheduleTrigger']);
  const reachable = new Set(wf.nodes.filter((n) => triggerTypes.has(n.type)).map((n) => n.name));
  let grew = true;
  while (grew) {
    grew = false;
    for (const [from, byType] of Object.entries(wf.connections)) {
      if (!reachable.has(from)) continue;
      for (const output of byType.main || []) {
        for (const t of output) {
          if (!reachable.has(t.node)) { reachable.add(t.node); grew = true; }
        }
      }
    }
  }
  const passive = new Set(['n8n-nodes-base.stickyNote', '@n8n/n8n-nodes-langchain.lmChatGoogleGemini']);
  for (const n of wf.nodes) {
    if (passive.has(n.type) || triggerTypes.has(n.type)) continue;
    if (!reachable.has(n.name)) fail(file, `node '${n.name}' is not reachable from any trigger`);
  }

  // webhooks in responseNode mode must be able to reach a respond node
  const respondNodes = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.respondToWebhook');
  const webhooks = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook' && n.parameters.responseMode === 'responseNode');
  if (webhooks.length && respondNodes.length === 0) fail(file, 'webhook expects a response node but none exists');

  if (failures === failuresBefore) console.log(`ok   ${file}: ${wf.nodes.length} nodes, ${agents.length} agents, ${respondNodes.length} respond nodes`);
}

if (failures) { console.error(`\n${failures} validation failure(s).`); process.exit(1); }
console.log('\nAll workflows valid.');
