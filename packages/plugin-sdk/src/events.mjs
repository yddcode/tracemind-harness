import { EVENT_SCHEMA, EVENT_TYPES } from './constants.mjs';

export const AGENT_EVENT_SCHEMA = EVENT_SCHEMA;
export const AGENT_EVENT_TYPES = EVENT_TYPES;

const FORBIDDEN_EVENT_FIELDS = new Set([
  'args', 'arguments', 'content', 'text', 'prompt', 'messages',
  'apiKey', 'token', 'secret', 'rawReceipt', 'receipt'
]);
const ORIGINS = ['pattern', 'model', 'test', 'adapter'];
const MODES = ['readonly', 'confirm'];
const DECISIONS = ['pending', 'allow', 'reject'];
const STATUSES = ['completed', 'failed', 'paused', 'cancelled'];
const LEVELS = ['receipt', 'task'];
const SHA256 = /^[a-f0-9]{64}$/;

export class PluginEventError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PluginEventError';
    this.code = 'INVALID_EVENT';
  }
}

function fail(message) {
  throw new PluginEventError(message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function scanForbidden(value, path = 'event') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanForbidden(item, `${path}[${index}]`));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_EVENT_FIELDS.has(key)) fail(`${path}.${key}: 公开事件不得包含原始参数、正文或凭据字段`);
    scanForbidden(child, `${path}.${key}`);
  }
}

function requireString(event, key, { min = 1, max = 200 } = {}) {
  const value = event[key];
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    fail(`${key}: 必须是长度 ${min}–${max} 的字符串`);
  }
}

function requireNonNegativeInt(event, key, { nullable = false } = {}) {
  const value = event[key];
  if (nullable && value === null) return;
  if (!Number.isInteger(value) || value < 0) fail(`${key}: 必须是非负整数`);
}

function requireBoolean(event, key) {
  if (typeof event[key] !== 'boolean') fail(`${key}: 必须是布尔值`);
}

function requireEnum(event, key, values) {
  if (!values.includes(event[key])) fail(`${key}: 必须是 ${values.join('/')} 之一`);
}

function requireRound(event) {
  requireNonNegativeInt(event, 'round');
  if (event.round < 1) fail('round: 必须大于等于 1');
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Validate the public, sanitized agent event contract.
 * Private tool arguments, source bodies, credentials and raw receipts are never valid here.
 */
export function validateAgentEvent(raw) {
  if (!isPlainObject(raw)) fail('event: 必须是对象');
  scanForbidden(raw);
  if (raw.schema !== AGENT_EVENT_SCHEMA) fail(`schema: 必须是 ${AGENT_EVENT_SCHEMA}`);
  requireString(raw, 'ledgerId', { max: 128 });
  requireString(raw, 'scopeId', { max: 128 });
  if (!Number.isInteger(raw.seq) || raw.seq < 1) fail('seq: 必须是正整数');
  if (!AGENT_EVENT_TYPES.includes(raw.type)) fail('type: 未知事件类型');

  switch (raw.type) {
    case 'plan':
      requireEnum(raw, 'origin', ORIGINS);
      requireEnum(raw, 'mode', MODES);
      requireBoolean(raw, 'resumed');
      requireNonNegativeInt(raw, 'requiredCount');
      if (raw.selectedCount !== undefined && raw.selectedCount !== null && !Number.isInteger(raw.selectedCount)) {
        fail('selectedCount: 必须是整数或 null');
      }
      if (raw.sourceCount !== undefined) requireNonNegativeInt(raw, 'sourceCount');
      if (raw.maxRounds !== undefined) requireNonNegativeInt(raw, 'maxRounds');
      if (raw.egress !== undefined) requireBoolean(raw, 'egress');
      break;
    case 'status':
      requireEnum(raw, 'status', STATUSES);
      if (raw.code !== null && typeof raw.code !== 'string') fail('code: 必须是字符串或 null');
      break;
    case 'tool_call':
      requireRound(raw);
      requireString(raw, 'callId', { max: 128 });
      requireString(raw, 'tool', { max: 128 });
      requireEnum(raw, 'origin', ORIGINS);
      break;
    case 'approval':
      requireRound(raw);
      requireString(raw, 'callId', { max: 128 });
      requireString(raw, 'tool', { max: 128 });
      requireEnum(raw, 'decision', DECISIONS);
      break;
    case 'tool_result':
      requireRound(raw);
      requireString(raw, 'callId', { max: 128 });
      requireString(raw, 'receiptId', { max: 256 });
      requireString(raw, 'tool', { max: 128 });
      requireBoolean(raw, 'ok');
      if (raw.exitCode !== null && !Number.isInteger(raw.exitCode)) fail('exitCode: 必须是整数或 null');
      requireBoolean(raw, 'timedOut');
      requireBoolean(raw, 'stopped');
      break;
    case 'verification':
      requireBoolean(raw, 'ok');
      requireEnum(raw, 'level', LEVELS);
      if (raw.code !== null && typeof raw.code !== 'string') fail('code: 必须是字符串或 null');
      if (raw.round !== undefined) requireRound(raw);
      for (const key of ['callId', 'receiptId', 'tool']) {
        if (raw[key] !== undefined) requireString(raw, key, { max: key === 'receiptId' ? 256 : 128 });
      }
      if (raw.outputChecked !== undefined) requireBoolean(raw, 'outputChecked');
      break;
    case 'artifact':
      requireRound(raw);
      requireString(raw, 'callId', { max: 128 });
      requireString(raw, 'receiptId', { max: 256 });
      requireString(raw, 'tool', { max: 128 });
      requireNonNegativeInt(raw, 'size');
      if (typeof raw.sha256 !== 'string' || !SHA256.test(raw.sha256)) {
        fail('sha256: 必须是 64 位小写十六进制摘要');
      }
      break;
  }
  return deepFreeze(structuredClone(raw));
}

export function createEventLedger({ ledgerId, scopeId }) {
  if (typeof ledgerId !== 'string' || !ledgerId.length || ledgerId.length > 128) {
    throw new PluginEventError('ledgerId 不合法');
  }
  if (typeof scopeId !== 'string' || !scopeId.length || scopeId.length > 128) {
    throw new PluginEventError('scopeId 不合法');
  }
  const events = [];
  function emit(type, fields = {}) {
    if (!isPlainObject(fields)) fail('事件字段必须是对象');
    const event = validateAgentEvent({
      ...fields,
      schema: AGENT_EVENT_SCHEMA,
      ledgerId,
      scopeId,
      seq: events.length + 1,
      type
    });
    events.push(event);
    return event;
  }
  return Object.freeze({
    ledgerId,
    scopeId,
    emit,
    events: () => [...events]
  });
}