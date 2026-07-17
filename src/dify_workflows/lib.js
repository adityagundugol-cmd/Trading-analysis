'use strict';
// Node/edge factories for Dify workflow DSL graphs (targeting DSL 0.3.0,
// Dify 1.x). Node ids are short alphanumeric strings referenced by
// {{#id.variable#}} templates and value_selectors.

const YAHOO_UA = 'User-Agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function baseNode(id, position, data, size = { width: 244, height: 98 }) {
  return {
    id,
    type: 'custom',
    position: { x: position[0], y: position[1] },
    positionAbsolute: { x: position[0], y: position[1] },
    sourcePosition: 'right',
    targetPosition: 'left',
    width: size.width,
    height: size.height,
    data: { desc: '', selected: false, ...data },
  };
}

function startNode(id, position, variables) {
  return baseNode(id, position, { title: 'Start', type: 'start', variables });
}

function textVar(variable, label, { required = false, maxLength = 64 } = {}) {
  return { variable, label, type: 'text-input', required, max_length: maxLength, options: [] };
}
function paragraphVar(variable, label, { required = false, maxLength = 1000 } = {}) {
  return { variable, label, type: 'paragraph', required, max_length: maxLength, options: [] };
}
function numberVar(variable, label, { required = false } = {}) {
  return { variable, label, type: 'number', required, options: [] };
}

function codeNode(id, position, title, code, inputs, outputs) {
  return baseNode(id, position, {
    title,
    type: 'code',
    code_language: 'javascript',
    code,
    variables: Object.entries(inputs).map(([variable, selector]) => ({ variable, value_selector: selector })),
    outputs: Object.fromEntries(Object.entries(outputs).map(([name, type]) => [name, { type, children: null }])),
  });
}

function httpNode(id, position, title, { url, headers = YAHOO_UA, tolerant = true, timeoutRead = 30 }) {
  const data = {
    title,
    type: 'http-request',
    method: 'get',
    url,
    authorization: { type: 'no-auth', config: null },
    headers,
    params: '',
    body: { type: 'none', data: [] },
    timeout: { max_connect_timeout: 10, max_read_timeout: timeoutRead, max_write_timeout: 10 },
    ssl_verify: true,
    variables: [],
    retry_config: { retry_enabled: true, max_retries: 2, retry_interval: 1000 },
  };
  if (tolerant) {
    data.error_strategy = 'default-value';
    data.default_value = [
      { key: 'body', type: 'string', value: '' },
      { key: 'status_code', type: 'number', value: 0 },
    ];
  }
  return baseNode(id, position, data);
}

function ifNode(id, position, title, selector, value = 'ok') {
  return baseNode(id, position, {
    title,
    type: 'if-else',
    logical_operator: 'and',
    cases: [{
      case_id: 'true',
      id: 'true',
      logical_operator: 'and',
      conditions: [{
        id: `${id}-cond-1`,
        varType: 'string',
        variable_selector: selector,
        comparison_operator: 'is',
        value,
      }],
    }],
  });
}

function llmNode(id, position, title, systemText, userText, temperature = 0.2) {
  return baseNode(id, position, {
    title,
    type: 'llm',
    model: {
      provider: 'langgenius/gemini/google',
      name: 'gemini-2.5-flash',
      mode: 'chat',
      completion_params: { temperature },
    },
    prompt_template: [
      { id: `${id}-sys`, role: 'system', text: systemText },
      { id: `${id}-user`, role: 'user', text: userText },
    ],
    context: { enabled: false, variable_selector: [] },
    vision: { enabled: false },
    variables: [],
  });
}

function endNode(id, position, title, outputs) {
  return baseNode(id, position, {
    title,
    type: 'end',
    outputs: outputs.map(([variable, selector]) => ({ variable, value_selector: selector })),
  });
}

// Edges need source/target node types; resolve them from the node list.
function buildEdges(nodes, links) {
  const typeOf = Object.fromEntries(nodes.map((n) => [n.id, n.data.type]));
  return links.map(([source, target, handle = 'source']) => {
    if (!typeOf[source]) throw new Error(`edge source '${source}' is not a node`);
    if (!typeOf[target]) throw new Error(`edge target '${target}' is not a node`);
    return {
      id: `${source}-${handle}-${target}`,
      type: 'custom',
      source,
      sourceHandle: handle,
      target,
      targetHandle: 'target',
      data: { sourceType: typeOf[source], targetType: typeOf[target], isInLoop: false },
      zIndex: 0,
    };
  });
}

function appShell({ name, description, icon, graph }) {
  return {
    app: {
      description,
      icon,
      icon_background: '#EFF1F5',
      mode: 'workflow',
      name,
      use_icon_as_answer_icon: false,
    },
    kind: 'app',
    version: '0.3.0',
    workflow: {
      conversation_variables: [],
      environment_variables: [],
      features: {
        file_upload: { image: { enabled: false, number_limits: 3, transfer_methods: ['local_file', 'remote_url'] } },
        opening_statement: '',
        retriever_resource: { enabled: false },
        sensitive_word_avoidance: { enabled: false },
        speech_to_text: { enabled: false },
        suggested_questions: [],
        suggested_questions_after_answer: { enabled: false },
        text_to_speech: { enabled: false, language: '', voice: '' },
      },
      graph: { ...graph, viewport: { x: 0, y: 0, zoom: 0.6 } },
    },
  };
}

module.exports = {
  YAHOO_UA, startNode, textVar, paragraphVar, numberVar,
  codeNode, httpNode, ifNode, llmNode, endNode, buildEdges, appShell,
};
