#!/usr/bin/env node
'use strict';
// Structural validation of the built Dify DSL YAML.
// Fails on: unparseable YAML, duplicate/unknown node ids in edges, dangling
// value_selectors, unresolvable {{#id.var#}} template references, code nodes
// whose JavaScript does not compile or define main, if-else branches without
// both edges, unreachable nodes, or LLM nodes without prompts.

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'dify');

let failures = 0;
const fail = (file, msg) => { failures++; console.error(`FAIL ${file}: ${msg}`); };

const files = fs.existsSync(OUT_DIR) ? fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.yml')) : [];
if (files.length === 0) { console.error('No built Dify workflows found. Run tools/build_dify.js first.'); process.exit(1); }

// outputs each node type exposes for downstream reference
function nodeOutputs(node) {
  const d = node.data;
  switch (d.type) {
    case 'start': return (d.variables || []).map((v) => v.variable);
    case 'code': return Object.keys(d.outputs || {});
    case 'http-request': return ['body', 'status_code', 'headers', 'files'];
    case 'llm': return ['text'];
    default: return [];
  }
}

for (const file of files) {
  const before = failures;
  let doc;
  try {
    doc = yaml.load(fs.readFileSync(path.join(OUT_DIR, file), 'utf8'));
  } catch (e) { fail(file, `invalid YAML: ${e.message}`); continue; }

  if (!doc || doc.kind !== 'app') fail(file, "missing kind: 'app'");
  if (!doc.app || doc.app.mode !== 'workflow') fail(file, 'app.mode must be workflow');
  if (!doc.version) fail(file, 'missing DSL version');
  const graph = doc.workflow && doc.workflow.graph;
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) { fail(file, 'missing workflow.graph nodes/edges'); continue; }

  const byId = {};
  for (const n of graph.nodes) {
    if (byId[n.id]) fail(file, `duplicate node id '${n.id}'`);
    byId[n.id] = n;
    if (!n.data || !n.data.type || !n.data.title) fail(file, `node '${n.id}' missing data.type/title`);
  }

  const outputsOf = Object.fromEntries(Object.entries(byId).map(([id, n]) => [id, new Set(nodeOutputs(n))]));

  const checkSelector = (sel, ctx) => {
    if (!Array.isArray(sel) || sel.length < 2) return fail(file, `${ctx}: malformed value_selector ${JSON.stringify(sel)}`);
    const [id, varName] = sel;
    if (!byId[id]) return fail(file, `${ctx}: selector references unknown node '${id}'`);
    if (!outputsOf[id].has(varName)) return fail(file, `${ctx}: node '${id}' has no output '${varName}'`);
  };

  for (const n of graph.nodes) {
    const d = n.data;
    if (d.type === 'code') {
      if (d.code_language !== 'javascript') fail(file, `code node '${n.id}' must be javascript`);
      try {
        // eslint-disable-next-line no-new-func
        const mainFn = new Function(`${d.code}\n;return typeof main === 'function' ? main : null;`)();
        if (!mainFn) fail(file, `code node '${n.id}' does not define main()`);
      } catch (e) {
        fail(file, `code node '${n.id}' has a syntax error: ${e.message}`);
      }
      for (const v of d.variables || []) checkSelector(v.value_selector, `code '${n.id}' input '${v.variable}'`);
      if (!d.outputs || !Object.keys(d.outputs).length) fail(file, `code node '${n.id}' declares no outputs`);
    }
    if (d.type === 'if-else') {
      for (const c of d.cases || []) for (const cond of c.conditions || []) checkSelector(cond.variable_selector, `if '${n.id}'`);
      const handles = graph.edges.filter((e) => e.source === n.id).map((e) => e.sourceHandle).sort();
      if (JSON.stringify(handles) !== JSON.stringify(['false', 'true'])) fail(file, `if-else '${n.id}' must have exactly one true and one false edge (got ${handles.join(',') || 'none'})`);
    }
    if (d.type === 'end') {
      if (!d.outputs || !d.outputs.length) fail(file, `end node '${n.id}' has no outputs`);
      for (const o of d.outputs || []) checkSelector(o.value_selector, `end '${n.id}' output '${o.variable}'`);
    }
    if (d.type === 'llm') {
      const roles = (d.prompt_template || []).map((p) => p.role);
      if (!roles.includes('system') || !roles.includes('user')) fail(file, `llm '${n.id}' needs system+user prompts`);
      if (!d.model || !d.model.name || !d.model.provider) fail(file, `llm '${n.id}' missing model config`);
    }
    // {{#id.var#}} template references in any string field of this node
    const text = JSON.stringify(d);
    for (const m of text.matchAll(/\{\{#([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)#\}\}/g)) {
      const [, id, varName] = m;
      if (['sys', 'env', 'conversation'].includes(id)) continue;
      if (!byId[id]) { fail(file, `node '${n.id}' references unknown node '${id}' in template`); continue; }
      if (!outputsOf[id].has(varName)) fail(file, `node '${n.id}' references missing output '${id}.${varName}'`);
    }
  }

  for (const e of graph.edges) {
    if (!byId[e.source]) fail(file, `edge '${e.id}' has unknown source '${e.source}'`);
    if (!byId[e.target]) fail(file, `edge '${e.id}' has unknown target '${e.target}'`);
    if (!['source', 'true', 'false'].includes(e.sourceHandle)) fail(file, `edge '${e.id}' has bad sourceHandle '${e.sourceHandle}'`);
  }

  // reachability from start
  const startIds = graph.nodes.filter((n) => n.data.type === 'start').map((n) => n.id);
  if (startIds.length !== 1) fail(file, `expected exactly one start node, found ${startIds.length}`);
  const reachable = new Set(startIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of graph.edges) {
      if (reachable.has(e.source) && !reachable.has(e.target)) { reachable.add(e.target); grew = true; }
    }
  }
  for (const n of graph.nodes) {
    if (!reachable.has(n.id)) fail(file, `node '${n.id}' (${n.data.title}) unreachable from start`);
  }
  if (!graph.nodes.some((n) => n.data.type === 'end')) fail(file, 'workflow has no end node');

  if (failures === before) {
    const llms = graph.nodes.filter((n) => n.data.type === 'llm').length;
    const ends = graph.nodes.filter((n) => n.data.type === 'end').length;
    console.log(`ok   ${file}: ${graph.nodes.length} nodes, ${llms} llm, ${ends} end`);
  }
}

if (failures) { console.error(`\n${failures} Dify validation failure(s).`); process.exit(1); }
console.log('\nAll Dify workflows valid.');
