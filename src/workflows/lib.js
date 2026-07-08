'use strict';
// Node factories + connection helpers for building n8n workflow JSON.
// Type versions are pinned to widely-deployed n8n 1.x conventions.

const YAHOO_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function webhook(name, position, path) {
  return {
    parameters: { httpMethod: 'POST', path, responseMode: 'responseNode', options: {} },
    name, type: 'n8n-nodes-base.webhook', typeVersion: 2, position,
  };
}

function scheduleTrigger(name, position, cronExpression) {
  return {
    parameters: { rule: { interval: [{ field: 'cronExpression', expression: cronExpression }] } },
    name, type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position,
  };
}

function code(name, position, jsCode) {
  return { parameters: { jsCode }, name, type: 'n8n-nodes-base.code', typeVersion: 2, position };
}

function http(name, position, { url, query = [], headers = [], responseFormat = null, timeout = 20000, neverError = true }) {
  const params = { url, options: { timeout, response: { response: {} } } };
  if (neverError) params.options.response.response.neverError = true;
  if (responseFormat) params.options.response.response.responseFormat = responseFormat;
  if (query.length) {
    params.sendQuery = true;
    params.queryParameters = { parameters: query.map(([n, v]) => ({ name: n, value: v })) };
  }
  const allHeaders = [['User-Agent', YAHOO_UA], ...headers];
  params.sendHeaders = true;
  params.headerParameters = { parameters: allHeaders.map(([n, v]) => ({ name: n, value: v })) };
  return {
    parameters: params, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position,
    retryOnFail: true, maxTries: 2, waitBetweenTries: 1500, onError: 'continueRegularOutput',
  };
}

function ifBoolean(name, position, leftExpr) {
  return {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{ id: 'cond-1', leftValue: leftExpr, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and',
      },
      options: {},
    },
    name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  };
}

function ifEquals(name, position, leftExpr, rightValue) {
  return {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
        conditions: [{ id: 'cond-1', leftValue: leftExpr, rightValue, operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and',
      },
      options: {},
    },
    name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position,
  };
}

function respond(name, position, bodyExpr, responseCode = null) {
  const params = { respondWith: 'json', responseBody: bodyExpr, options: {} };
  if (responseCode) params.options.responseCode = responseCode;
  return { parameters: params, name, type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position };
}

function agent(name, position, systemMessage, textExpr) {
  return {
    parameters: { promptType: 'define', text: textExpr, options: { systemMessage } },
    name, type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position,
  };
}

function gemini(name, position, temperature = 0.2) {
  return {
    parameters: { modelName: 'models/gemini-2.5-flash', options: { temperature } },
    name, type: '@n8n/n8n-nodes-langchain.lmChatGoogleGemini', typeVersion: 1, position,
  };
}

function noOp(name, position) {
  return { parameters: {}, name, type: 'n8n-nodes-base.noOp', typeVersion: 1, position };
}

function sticky(name, position, content, width = 360, height = 220, color = 4) {
  return { parameters: { content, width, height, color }, name, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position };
}

// Chain nodes with main connections: connectMain(c, 'A', 'B') or from a
// specific output index: connectMain(c, 'If', 'B', 1) for the false branch.
function connectMain(connections, from, to, fromIndex = 0) {
  if (!connections[from]) connections[from] = {};
  if (!connections[from].main) connections[from].main = [];
  while (connections[from].main.length <= fromIndex) connections[from].main.push([]);
  connections[from].main[fromIndex].push({ node: to, type: 'main', index: 0 });
  return connections;
}

function connectModel(connections, modelNode, agentNode) {
  if (!connections[modelNode]) connections[modelNode] = {};
  connections[modelNode].ai_languageModel = [[{ node: agentNode, type: 'ai_languageModel', index: 0 }]];
  return connections;
}

module.exports = {
  webhook, scheduleTrigger, code, http, ifBoolean, ifEquals,
  respond, agent, gemini, noOp, sticky, connectMain, connectModel,
};
