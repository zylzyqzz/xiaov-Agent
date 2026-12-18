#!/usr/bin/env node
/**
 * Moss Computer-Use MCP Server (Model Context Protocol, JSON-RPC 2.0 over stdio)
 *
 * Zero-dependency Node.js ES Module exposing Moss's Windows Computer-Use tools
 * (`server/tools/computerUse.mjs`) to MCP hosts such as DeepSeek Harness (dsh),
 * Claude Code, and OpenClaw.
 *
 * Transport:
 * - Supports standard MCP newline-delimited JSON-RPC 2.0 over stdin/stdout
 * - Also accepts LSP-style `Content-Length: <bytes>\r\n\r\n<json>` framing
 *   and replies in the same framing used by the caller.
 * - Never writes diagnostic logs to stdout (stderr only when MOSS_MCP_DEBUG=1).
 *
 * Authorization:
 * - Reads live `permissions` on every `tools/call` from `server/harness/store.mjs`
 *   (`getProfile().permissions`).
 * - Set `MOSS_MCP_ALLOW_PC=true` (or `1`) for local CLI/MCP testing without
 *   toggling `server/data/profile.json`.
 */

import { COMPUTER_USE_TOOL_DEFS, executeComputerUseTool } from '../tools/computerUse.mjs';
import { getProfile } from '../harness/store.mjs';

const SERVER_INFO = Object.freeze({
  name: 'moss-computer-use',
  version: '1.0.0',
});

const PROTOCOL_VERSION = '2024-11-05';
const DEBUG = /^(1|true|yes)$/i.test(String(process.env.MOSS_MCP_DEBUG || '').trim());

// JSON-RPC 2.0 standard error codes
const ERR_PARSE = -32700;
const ERR_INVALID_REQUEST = -32600;
const ERR_METHOD_NOT_FOUND = -32601;
const ERR_INVALID_PARAMS = -32602;
const ERR_INTERNAL = -32603;

function debugLog(...args) {
  if (DEBUG) {
    process.stderr.write(`[moss-computer-use] ${args.join(' ')}\n`);
  }
}

/**
 * Convert OpenAI/DeepSeek function-calling tool definitions into standard MCP tool schemas.
 */
function buildMcpTools() {
  return COMPUTER_USE_TOOL_DEFS.map((def) => {
    const fn = def?.function || def;
    const params = fn?.parameters || { type: 'object', properties: {} };
    const inputSchema = {
      type: params.type || 'object',
      properties: params.properties || {},
    };
    if (Array.isArray(params.required)) {
      inputSchema.required = params.required;
    }
    return {
      name: fn.name,
      description: fn.description || '',
      inputSchema,
    };
  });
}

const MCP_TOOLS = buildMcpTools();
const KNOWN_TOOL_NAMES = new Set(MCP_TOOLS.map((t) => t.name));

/**
 * Read live permissions from Moss profile store, applying optional local test override.
 */
function resolveLivePermissions() {
  let base = {};
  try {
    const profile = getProfile();
    if (profile?.permissions && typeof profile.permissions === 'object') {
      base = { ...profile.permissions };
    }
  } catch (err) {
    debugLog('Failed to read profile permissions:', err?.message || String(err));
  }

  const allowOverride = String(process.env.MOSS_MCP_ALLOW_PC || '').trim().toLowerCase();
  if (allowOverride === 'true' || allowOverride === '1') {
    base.computerControl = true;
  }

  return base;
}

/**
 * Serialize and write a JSON-RPC 2.0 message to stdout using the requested framing.
 */
function sendMessage(payload, framing = 'jsonl') {
  const json = JSON.stringify(payload);
  if (framing === 'content-length') {
    const byteLength = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${byteLength}\r\n\r\n${json}`, 'utf8');
  } else {
    process.stdout.write(`${json}\n`, 'utf8');
  }
}

function sendResult(id, result, framing) {
  sendMessage({ jsonrpc: '2.0', id, result }, framing);
}

function sendError(id, code, message, data, framing) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  sendMessage({ jsonrpc: '2.0', id: id ?? null, error }, framing);
}

/**
 * Handle a single parsed JSON-RPC 2.0 message.
 */
async function handleJsonRpcMessage(msg, framing) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    sendError(null, ERR_INVALID_REQUEST, 'Invalid Request: expected a JSON object', undefined, framing);
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const { id, method, params } = msg;

  if (msg.jsonrpc !== '2.0' || typeof method !== 'string' || !method) {
    if (hasId) {
      sendError(id, ERR_INVALID_REQUEST, 'Invalid Request: missing jsonrpc "2.0" or method', undefined, framing);
    }
    return;
  }

  debugLog(`<- ${method}${hasId ? ` (id=${JSON.stringify(id)})` : ' (notification)'}`);

  try {
    switch (method) {
      case 'initialize': {
        const result = {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {
            tools: {},
          },
          serverInfo: SERVER_INFO,
        };
        if (hasId) sendResult(id, result, framing);
        return;
      }

      case 'notifications/initialized':
      case 'initialized':
      case 'notifications/cancelled': {
        // Standard MCP notification: no-op ack (respond only if caller sent an id)
        if (hasId) sendResult(id, {}, framing);
        return;
      }

      case 'ping': {
        if (hasId) sendResult(id, {}, framing);
        return;
      }

      case 'tools/list': {
        if (hasId) {
          sendResult(id, { tools: MCP_TOOLS }, framing);
        }
        return;
      }

      case 'tools/call': {
        const toolName = typeof params?.name === 'string' ? params.name.trim() : '';
        const toolArgs =
          params?.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
            ? params.arguments
            : {};

        if (!toolName) {
          if (hasId) {
            sendError(id, ERR_INVALID_PARAMS, 'Invalid params: "name" must be a non-empty string', undefined, framing);
          }
          return;
        }

        if (!KNOWN_TOOL_NAMES.has(toolName)) {
          if (hasId) {
            const unknownResult = {
              ok: false,
              code: 'UNKNOWN_TOOL',
              error: `Unknown tool: ${toolName}`,
            };
            sendResult(
              id,
              {
                content: [{ type: 'text', text: JSON.stringify(unknownResult) }],
                isError: true,
              },
              framing,
            );
          }
          return;
        }

        const permissions = resolveLivePermissions();
        const execResult = await executeComputerUseTool(toolName, toolArgs, permissions);
        const normalized =
          execResult && typeof execResult === 'object'
            ? execResult
            : { ok: false, error: 'Tool returned an empty result' };

        if (hasId) {
          sendResult(
            id,
            {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(normalized),
                },
              ],
              isError: !normalized.ok,
            },
            framing,
          );
        }
        return;
      }

      default: {
        // Ignore unknown notifications per JSON-RPC 2.0 spec; error on unknown requests
        if (hasId) {
          sendError(id, ERR_METHOD_NOT_FOUND, `Method not found: ${method}`, undefined, framing);
        }
      }
    }
  } catch (err) {
    debugLog(`Error handling ${method}:`, err?.stack || err?.message || String(err));
    if (hasId) {
      sendError(id, ERR_INTERNAL, err?.message || 'Internal server error', undefined, framing);
    }
  }
}

// ---------------------------------------------------------------------------
// Dual-Mode Stdio Framing Parser (Newline-Delimited JSON + Content-Length)
// ---------------------------------------------------------------------------

let rawBuffer = Buffer.alloc(0);
let stdinEnded = false;
let processingChain = Promise.resolve();

function enqueueRawJson(rawText, framing) {
  processingChain = processingChain.then(async () => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      sendError(null, ERR_PARSE, `Parse error: ${err?.message || 'invalid JSON'}`, undefined, framing);
      return;
    }

    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        sendError(null, ERR_INVALID_REQUEST, 'Invalid Request: empty batch', undefined, framing);
        return;
      }
      for (const item of parsed) {
        await handleJsonRpcMessage(item, framing);
      }
      return;
    }

    await handleJsonRpcMessage(parsed, framing);
  });
}

function findHeaderTerminator(buf) {
  const crlfIdx = buf.indexOf('\r\n\r\n');
  if (crlfIdx !== -1) return { index: crlfIdx, sepLen: 4 };
  const lfIdx = buf.indexOf('\n\n');
  if (lfIdx !== -1) return { index: lfIdx, sepLen: 2 };
  return null;
}

function startsWithHeaderPrefix(buf) {
  // Check for "Content-Length:" or "Content-Type:" (or partial prefix while buffering)
  const head = buf.subarray(0, Math.min(buf.length, 32)).toString('ascii').toLowerCase();
  if (head.startsWith('{') || head.startsWith('[')) return false;
  if (head.startsWith('content-length:') || head.startsWith('content-type:')) return true;
  // Partial header still arriving (e.g., "Content-")
  if (!head.includes('\n') && ('content-length:'.startsWith(head) || 'content-type:'.startsWith(head))) {
    return true;
  }
  return false;
}

function drainBuffer(isFinal = false) {
  while (rawBuffer.length > 0) {
    // Skip leading whitespace / blank lines between frames
    let skip = 0;
    while (skip < rawBuffer.length && (rawBuffer[skip] === 0x0d || rawBuffer[skip] === 0x0a || rawBuffer[skip] === 0x20 || rawBuffer[skip] === 0x09)) {
      skip += 1;
    }
    if (skip > 0) {
      rawBuffer = rawBuffer.subarray(skip);
      if (rawBuffer.length === 0) break;
    }

    // Mode 1: Content-Length header framing
    if (startsWithHeaderPrefix(rawBuffer)) {
      const term = findHeaderTerminator(rawBuffer);
      if (!term) {
        if (isFinal) rawBuffer = Buffer.alloc(0);
        break;
      }
      const headerStr = rawBuffer.subarray(0, term.index).toString('ascii');
      const match = /content-length\s*:\s*(\d+)/i.exec(headerStr);
      if (!match) {
        sendError(null, ERR_PARSE, 'Parse error: missing Content-Length header', undefined, 'content-length');
        rawBuffer = rawBuffer.subarray(term.index + term.sepLen);
        continue;
      }
      const contentLength = Number.parseInt(match[1], 10);
      const bodyStart = term.index + term.sepLen;
      if (rawBuffer.length < bodyStart + contentLength) {
        // Wait for remaining body bytes
        break;
      }
      const bodyText = rawBuffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8');
      rawBuffer = rawBuffer.subarray(bodyStart + contentLength);
      enqueueRawJson(bodyText, 'content-length');
      continue;
    }

    // Mode 2: Standard MCP newline-delimited JSON-RPC
    const nlIdx = rawBuffer.indexOf(0x0a);
    if (nlIdx === -1) {
      if (isFinal) {
        const remaining = rawBuffer.toString('utf8');
        rawBuffer = Buffer.alloc(0);
        enqueueRawJson(remaining, 'jsonl');
      }
      break;
    }

    const line = rawBuffer.subarray(0, nlIdx).toString('utf8');
    rawBuffer = rawBuffer.subarray(nlIdx + 1);
    enqueueRawJson(line, 'jsonl');
  }
}

process.stdin.on('data', (chunk) => {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
  rawBuffer = rawBuffer.length === 0 ? buf : Buffer.concat([rawBuffer, buf]);
  drainBuffer(false);
});

process.stdin.on('end', () => {
  stdinEnded = true;
  drainBuffer(true);
  processingChain.finally(() => {
    debugLog('stdin closed; all requests drained, exiting.');
  });
});

process.stdin.on('error', (err) => {
  debugLog('stdin error:', err?.message || String(err));
});

process.stdout.on('error', (err) => {
  if (err?.code === 'EPIPE') {
    process.exit(0);
  }
});

// Keep stdin flowing
process.stdin.resume();

debugLog(`Server ready (${SERVER_INFO.name}@${SERVER_INFO.version}, protocol ${PROTOCOL_VERSION}, tools=${MCP_TOOLS.length})`);
