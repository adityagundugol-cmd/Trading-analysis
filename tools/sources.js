'use strict';
// Shared source loading for both platform builds.
// `// @include <path relative to src/>` lines in payload sources are replaced
// with the referenced file's content. Core files themselves must not include
// (single-level expansion, enforced).

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const INCLUDE_RE = /^[ \t]*\/\/[ \t]*@include[ \t]+(\S+)[ \t]*$/;

function expandIncludes(source, fromLabel) {
  const out = [];
  for (const line of source.split('\n')) {
    const m = line.match(INCLUDE_RE);
    if (!m) { out.push(line); continue; }
    const incPath = path.join(SRC, m[1]);
    if (!fs.existsSync(incPath)) throw new Error(`${fromLabel}: @include not found: ${m[1]}`);
    const included = fs.readFileSync(incPath, 'utf8');
    if (included.split('\n').some((l) => INCLUDE_RE.test(l))) {
      throw new Error(`${fromLabel}: nested @include in ${m[1]} is not allowed`);
    }
    out.push(`// ---- begin ${m[1]} (inlined) ----`);
    out.push(included.trimEnd());
    out.push(`// ---- end ${m[1]} ----`);
  }
  return out.join('\n');
}

function readNodeSource(name) {
  const p = path.join(SRC, 'nodes', `${name}.js`);
  return expandIncludes(fs.readFileSync(p, 'utf8'), `nodes/${name}.js`);
}

function readDifyNodeSource(name) {
  const p = path.join(SRC, 'dify_nodes', `${name}.js`);
  return expandIncludes(fs.readFileSync(p, 'utf8'), `dify_nodes/${name}.js`);
}

function readPrompt(name) {
  return fs.readFileSync(path.join(SRC, 'prompts', `${name}.md`), 'utf8');
}

// Evaluate a core file and pull named top-level bindings out of it (build-time
// use only, e.g. reading GLOBAL_TICKERS to precompute the spark URL).
function evalCoreBinding(coreFile, bindingName) {
  const src = fs.readFileSync(path.join(SRC, 'core', coreFile), 'utf8');
  // eslint-disable-next-line no-new-func
  return new Function(`${src}\n;return ${bindingName};`)();
}

module.exports = { readNodeSource, readDifyNodeSource, readPrompt, evalCoreBinding, ROOT };
