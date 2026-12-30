import {
  PLUGIN_API_VERSION,
  PLUGIN_KINDS,
  PLUGIN_MANIFEST_SCHEMA,
  PLUGIN_PERMISSIONS,
  TOOL_RISKS,
  UI_SLOTS
} from './constants.mjs';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const PLUGIN_ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const TOOL_NAME = /^[a-z][a-z0-9_]{2,47}$/;
const UI_ID = /^[a-z][a-z0-9-]{2,47}$/;
const SOURCE_ID = /^[a-z][a-z0-9._-]{1,47}$/;
const RELATIVE_ENTRY = /^\.\/[A-Za-z0-9._/-]+$/;

const TOP_KEYS = new Set([
  'schema', 'apiVersion', 'id', 'name', 'version', 'kind', 'description', 'permissions', 'contributes'
]);
const CONTRIBUTION_KEYS = new Set(['tools', 'ui', 'engines', 'knowledgeSources']);
const TOOL_KEYS = new Set(['name', 'description', 'risk', 'permission', 'parameters']);
const UI_KEYS = new Set(['id', 'slot', 'title', 'entry', 'order']);
const ENGINE_KEYS = new Set(['id', 'name', 'transport']);
const SOURCE_KEYS = new Set(['id', 'name']);
const READ_ONLY_PERMISSIONS = new Set(['project.read']);
const CONFIRM_PERMISSIONS = new Set([
  'project.write', 'process.exec', 'network', 'model.call', 'secrets'
]);

export class PluginValidationError extends Error {
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.name = 'PluginValidationError';
    this.code = 'INVALID_MANIFEST';
    this.path = path;
  }
}

function fail(path, message) {
  throw new PluginValidationError(path, message);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function assertPlainObject(value, path) {
  if (!isPlainObject(value)) fail(path, '必须是普通对象');
}

function assertOnlyKeys(object, allowed, path) {
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) fail(`${path}.${key}`, '未知字段');
  }
}

function assertString(value, path, { min = 1, max = 500 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
    fail(path, `必须是长度 ${min}–${max} 的非空字符串`);
  }
}

function assertArray(value, path) {
  if (!Array.isArray(value)) fail(path, '必须是数组');
}

function assertUniqueIds(items, pick, path) {
  const seen = new Set();
  for (let index = 0; index < items.length; index++) {
    const id = pick(items[index]);
    if (seen.has(id)) fail(`${path}[${index}]`, `重复标识 ${id}`);
    seen.add(id);
  }
}

function jsonClone(value, path) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    fail(path, '必须是可序列化的 JSON 值');
  }
  if (text === undefined) fail(path, '必须是可序列化的 JSON 值');
  return JSON.parse(text);
}

function validateTool(tool, path, declaredPermissions, seen) {
  assertPlainObject(tool, path);
  assertOnlyKeys(tool, TOOL_KEYS, path);
  assertString(tool.name, `${path}.name`);
  if (!TOOL_NAME.test(tool.name)) fail(`${path}.name`, '工具名只允许小写字母、数字和下划线，长度 3–48');
  if (seen.has(tool.name)) fail(`${path}.name`, `重复工具名 ${tool.name}`);
  seen.add(tool.name);
  assertString(tool.description, `${path}.description`, { max: 1000 });
  if (!TOOL_RISKS.includes(tool.risk)) fail(`${path}.risk`, 'risk 必须是 read 或 confirm');
  if (!PLUGIN_PERMISSIONS.includes(tool.permission)) {
    fail(`${path}.permission`, '必须声明一个已知权限');
  }
  if (!declaredPermissions.has(tool.permission)) {
    fail(`${path}.permission`, '工具权限必须同时出现在插件 permissions 中');
  }
  if (tool.risk === 'read' && !READ_ONLY_PERMISSIONS.has(tool.permission)) {
    fail(`${path}.permission`, '只读工具只能使用 project.read');
  }
  if (tool.risk === 'confirm' && !CONFIRM_PERMISSIONS.has(tool.permission)) {
    fail(`${path}.permission`, '确认类工具应声明写入、执行、联网或模型等权限');
  }
  assertPlainObject(tool.parameters, `${path}.parameters`);
  if (tool.parameters.type !== 'object') fail(`${path}.parameters.type`, '参数描述必须为 object');
  jsonClone(tool.parameters, `${path}.parameters`);
}

function validateUi(ui, path, seen) {
  assertPlainObject(ui, path);
  assertOnlyKeys(ui, UI_KEYS, path);
  assertString(ui.id, `${path}.id`, { max: 48 });
  if (!UI_ID.test(ui.id)) fail(`${path}.id`, 'UI 标识只允许小写字母、数字和连字符');
  if (seen.has(ui.id)) fail(`${path}.id`, `重复 UI 标识 ${ui.id}`);
  seen.add(ui.id);
  if (!UI_SLOTS.includes(ui.slot)) fail(`${path}.slot`, '未知 UI 槽位');
  assertString(ui.title, `${path}.title`, { max: 80 });
  assertString(ui.entry, `${path}.entry`, { max: 200 });
  if (!RELATIVE_ENTRY.test(ui.entry) || ui.entry.includes('\\') ||
      ui.entry.split('/').some(part => part === '..' || part === '')) {
    fail(`${path}.entry`, 'entry 必须是无路径穿越的 ./ 相对路径');
  }
  if (!/\.(?:js|mjs|html)$/.test(ui.entry)) fail(`${path}.entry`, 'entry 只允许 .js、.mjs 或 .html');
  if (ui.order !== undefined && (!Number.isInteger(ui.order) || Math.abs(ui.order) > 1000)) {
    fail(`${path}.order`, 'order 必须是 -1000 到 1000 的整数');
  }
}

function validateEngine(engine, path, seen) {
  assertPlainObject(engine, path);
  assertOnlyKeys(engine, ENGINE_KEYS, path);
  assertString(engine.id, `${path}.id`, { max: 48 });
  if (!TOOL_NAME.test(engine.id)) fail(`${path}.id`, '引擎标识只允许小写字母、数字和下划线');
  if (seen.has(engine.id)) fail(`${path}.id`, `重复引擎标识 ${engine.id}`);
  seen.add(engine.id);
  assertString(engine.name, `${path}.name`, { max: 80 });
  if (!['local', 'cloud'].includes(engine.transport)) {
    fail(`${path}.transport`, 'transport 必须是 local 或 cloud');
  }
}

function validateSource(source, path, seen) {
  assertPlainObject(source, path);
  assertOnlyKeys(source, SOURCE_KEYS, path);
  assertString(source.id, `${path}.id`, { max: 48 });
  if (!SOURCE_ID.test(source.id)) fail(`${path}.id`, '知识源标识格式不正确');
  if (seen.has(source.id)) fail(`${path}.id`, `重复知识源标识 ${source.id}`);
  seen.add(source.id);
  assertString(source.name, `${path}.name`, { max: 80 });
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Validate a plugin manifest and return a deeply frozen JSON-safe copy.
 * Unknown fields are rejected for v1 so typos cannot silently change grants.
 */
export function validateManifest(raw) {
  assertPlainObject(raw, 'manifest');
  assertOnlyKeys(raw, TOP_KEYS, 'manifest');
  if (raw.schema !== PLUGIN_MANIFEST_SCHEMA) fail('manifest.schema', `必须是 ${PLUGIN_MANIFEST_SCHEMA}`);
  if (raw.apiVersion !== PLUGIN_API_VERSION) fail('manifest.apiVersion', `必须是 ${PLUGIN_API_VERSION}`);
  assertString(raw.id, 'manifest.id', { max: 64 });
  if (!PLUGIN_ID.test(raw.id)) fail('manifest.id', '插件 ID 格式不正确');
  assertString(raw.name, 'manifest.name', { max: 80 });
  assertString(raw.version, 'manifest.version', { max: 64 });
  if (!SEMVER.test(raw.version)) fail('manifest.version', '版本必须是 semver（如 0.1.0）');
  if (!PLUGIN_KINDS.includes(raw.kind)) fail('manifest.kind', '未知插件类型');
  assertString(raw.description, 'manifest.description', { max: 500 });

  assertArray(raw.permissions, 'manifest.permissions');
  const permissionSet = new Set();
  for (let i = 0; i < raw.permissions.length; i++) {
    const permission = raw.permissions[i];
    if (!PLUGIN_PERMISSIONS.includes(permission)) {
      fail(`manifest.permissions[${i}]`, `未知权限 ${String(permission)}`);
    }
    if (permissionSet.has(permission)) fail(`manifest.permissions[${i}]`, `重复权限 ${permission}`);
    permissionSet.add(permission);
  }

  assertPlainObject(raw.contributes, 'manifest.contributes');
  assertOnlyKeys(raw.contributes, CONTRIBUTION_KEYS, 'manifest.contributes');
  const contributes = raw.contributes;
  const tools = contributes.tools ?? [];
  const ui = contributes.ui ?? [];
  const engines = contributes.engines ?? [];
  const knowledgeSources = contributes.knowledgeSources ?? [];
  assertArray(tools, 'manifest.contributes.tools');
  assertArray(ui, 'manifest.contributes.ui');
  assertArray(engines, 'manifest.contributes.engines');
  assertArray(knowledgeSources, 'manifest.contributes.knowledgeSources');
  if (tools.length > 32) fail('manifest.contributes.tools', '单插件最多声明 32 个工具');
  if (ui.length > 16) fail('manifest.contributes.ui', '单插件最多声明 16 个 UI 贡献');

  const toolNames = new Set();
  for (let i = 0; i < tools.length; i++) {
    validateTool(tools[i], `manifest.contributes.tools[${i}]`, permissionSet, toolNames);
  }
  const uiIds = new Set();
  for (let i = 0; i < ui.length; i++) validateUi(ui[i], `manifest.contributes.ui[${i}]`, uiIds);
  const engineIds = new Set();
  for (let i = 0; i < engines.length; i++) validateEngine(engines[i], `manifest.contributes.engines[${i}]`, engineIds);
  const sourceIds = new Set();
  for (let i = 0; i < knowledgeSources.length; i++) {
    validateSource(knowledgeSources[i], `manifest.contributes.knowledgeSources[${i}]`, sourceIds);
  }

  if (raw.kind === 'knowledge') {
    for (const permission of permissionSet) {
      if (permission !== 'project.read') fail('manifest.permissions', '知识插件只允许 project.read');
    }
    if (!tools.length && !knowledgeSources.length) {
      fail('manifest.contributes', '知识插件至少声明一个工具或知识源');
    }
    if (ui.length || engines.length) fail('manifest.contributes', '知识插件不能声明 UI 或引擎贡献');
  } else if (raw.kind === 'tool') {
    if (!tools.length) fail('manifest.contributes.tools', '工具插件必须至少声明一个工具');
    if (ui.length || engines.length) fail('manifest.contributes', '工具插件不能声明 UI 或引擎贡献');
  } else if (raw.kind === 'engine') {
    if (!engines.length) fail('manifest.contributes.engines', '引擎插件必须至少声明一个引擎');
    if (tools.length || ui.length) fail('manifest.contributes', '引擎插件不能声明工具或 UI 贡献');
  } else if (raw.kind === 'ui') {
    if (!ui.length) fail('manifest.contributes.ui', 'UI 插件必须至少声明一个 UI 槽位');
    if (permissionSet.size) fail('manifest.permissions', 'UI 插件不得直接声明宿主权限');
    if (tools.length || engines.length || knowledgeSources.length) {
      fail('manifest.contributes', 'UI 插件不能声明工具、引擎或知识源');
    }
  }

  return deepFreeze(jsonClone(raw, 'manifest'));
}

export function manifestTools(manifest) {
  return manifest.contributes.tools ?? [];
}