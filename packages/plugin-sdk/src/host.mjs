import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { PLUGIN_API_VERSION, PLUGIN_PERMISSIONS } from './constants.mjs';
import { createEventLedger } from './events.mjs';
import { manifestTools, validateManifest } from './manifest.mjs';
import { listUiContributions } from './slots.mjs';

export class PluginHostError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PluginHostError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function cloneJson(value, code, label) {
  try {
    return structuredClone(value);
  } catch {
    throw new PluginHostError(code, `${label} 必须是可序列化对象`);
  }
}

function fail(code, message, details) {
  throw new PluginHostError(code, message, details);
}

/**
 * Stage-1 reference host. It enforces manifest validation, task-level permissions,
 * read-only vs confirm approval and sanitized event emission. It deliberately does
 * NOT sandbox plugin code: only trusted, in-process plugins may be registered today.
 */
export function createPluginHost({
  hostApi = PLUGIN_API_VERSION,
  now = () => new Date(),
  supportedPermissions = PLUGIN_PERMISSIONS.filter(permission => permission !== 'secrets')
} = {}) {
  if (hostApi !== PLUGIN_API_VERSION) {
    fail('UNSUPPORTED_HOST_API', `不支持的插件 API 版本 ${String(hostApi)}`);
  }
  const supported = new Set(supportedPermissions);
  const plugins = new Map();
  const toolOwners = new Map();

  function register(plugin) {
    if (!isPlainObject(plugin)) fail('INVALID_PLUGIN', '注册对象必须是 { manifest, tools }');
    const extraKeys = Object.keys(plugin).filter(key => !['manifest', 'tools'].includes(key));
    if (extraKeys.length) fail('INVALID_PLUGIN', `注册对象包含未知字段 ${extraKeys.join(', ')}`);
    let manifest;
    try {
      manifest = validateManifest(plugin.manifest);
    } catch (error) {
      if (error?.code === 'INVALID_MANIFEST') {
        fail('INVALID_MANIFEST', error.message, { path: error.path });
      }
      throw error;
    }
    if (plugins.has(manifest.id)) fail('DUPLICATE_PLUGIN', `插件 ${manifest.id} 已注册`);
    const tools = plugin.tools ?? {};
    if (!isPlainObject(tools)) fail('TOOL_HANDLER_MISMATCH', 'tools 必须是工具处理函数对象');
    const descriptors = manifestTools(manifest);
    const descriptorNames = new Set(descriptors.map(tool => tool.name));
    const handlerNames = Object.keys(tools);
    if (handlerNames.length !== descriptorNames.size ||
        handlerNames.some(name => !descriptorNames.has(name)) ||
        descriptors.some(tool => typeof tools[tool.name] !== 'function')) {
      fail('TOOL_HANDLER_MISMATCH', '工具 handler 必须与清单中声明的工具一一对应');
    }
    for (const tool of descriptors) {
      if (toolOwners.has(tool.name)) {
        fail('DUPLICATE_TOOL', `工具 ${tool.name} 已由插件 ${toolOwners.get(tool.name)} 注册`);
      }
    }
    for (const tool of descriptors) toolOwners.set(tool.name, manifest.id);
    plugins.set(manifest.id, Object.freeze({
      manifest,
      tools: Object.freeze(Object.fromEntries(descriptors.map(tool => [tool.name, tools[tool.name]])))
    }));
    return manifest;
  }

  function unregister(pluginId) {
    const record = plugins.get(pluginId);
    if (!record) return false;
    for (const tool of manifestTools(record.manifest)) {
      if (toolOwners.get(tool.name) === pluginId) toolOwners.delete(tool.name);
    }
    plugins.delete(pluginId);
    return true;
  }

  function listManifests({ kind } = {}) {
    const all = [...plugins.values()].map(record => record.manifest);
    return kind === undefined ? all : all.filter(manifest => manifest.kind === kind);
  }

  function listUi(slot) {
    return listUiContributions(listManifests(), slot);
  }

  function createTask({
    goal,
    mode = 'readonly',
    permissions = [],
    tools = null,
    scope = {},
    approve = null,
    maxCalls = 32
  } = {}) {
    if (typeof goal !== 'string' || !goal.trim() || goal.length > 500) {
      fail('INVALID_TASK', 'goal 必须是 1–500 字符的字符串');
    }
    if (!['readonly', 'confirm'].includes(mode)) fail('INVALID_TASK', 'mode 必须是 readonly 或 confirm');
    if (!Array.isArray(permissions)) fail('INVALID_TASK', 'permissions 必须是数组');
    const granted = new Set();
    for (const permission of permissions) {
      if (!PLUGIN_PERMISSIONS.includes(permission)) fail('INVALID_TASK', `未知权限 ${String(permission)}`);
      if (!supported.has(permission)) fail('PERMISSION_UNSUPPORTED', `当前宿主不支持权限 ${permission}`);
      if (granted.has(permission)) fail('INVALID_TASK', `重复授权 ${permission}`);
      granted.add(permission);
    }
    let taskTools = null;
    if (tools !== null) {
      if (!Array.isArray(tools) || tools.some(name => typeof name !== 'string' || !name)) {
        fail('INVALID_TASK', 'tools 必须是工具名数组或 null');
      }
      taskTools = new Set(tools);
    }
    if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 64) {
      fail('INVALID_TASK', 'maxCalls 必须是 1–64 的整数');
    }
    if (approve !== null && typeof approve !== 'function') fail('INVALID_TASK', 'approve 必须是函数或 null');
    const taskScope = cloneJson(scope, 'INVALID_TASK', 'scope');
    if (!isPlainObject(taskScope)) fail('INVALID_TASK', 'scope 必须是普通对象');

    const ledgerId = randomUUID();
    const scopeId = randomUUID();
    const ledger = createEventLedger({ ledgerId, scopeId });
    const receipts = new Map();
    let round = 0;
    let closed = false;
    let finalStatus = null;

    ledger.emit('plan', {
      origin: 'adapter',
      mode,
      resumed: false,
      requiredCount: 0,
      maxRounds: maxCalls,
      selectedCount: null,
      sourceCount: 0,
      egress: false
    });

    async function invoke(toolName, args = {}) {
      if (closed) fail('TASK_CLOSED', '任务已结束');
      if (round >= maxCalls) fail('ROUND_LIMIT', '工具调用次数已达上限');
      if (typeof toolName !== 'string' || !toolName) fail('UNKNOWN_TOOL', '未知工具');
      if (!isPlainObject(args)) fail('INVALID_ARGUMENTS', '工具参数必须是普通对象');
      const clonedArgs = cloneJson(args, 'INVALID_ARGUMENTS', 'args');
      const ownerId = toolOwners.get(toolName);
      if (!ownerId) fail('UNKNOWN_TOOL', `未注册工具 ${toolName}`);
      const record = plugins.get(ownerId);
      const descriptor = manifestTools(record.manifest).find(tool => tool.name === toolName);
      if (taskTools && !taskTools.has(toolName)) fail('TOOL_DENIED', `工具 ${toolName} 不在任务范围内`);
      if (!granted.has(descriptor.permission)) fail('TOOL_DENIED', `任务未授予 ${descriptor.permission}`);
      if (mode === 'readonly' && descriptor.risk !== 'read') {
        fail('TOOL_DENIED', '只读任务不能调用确认类工具');
      }

      round += 1;
      const callId = randomUUID();
      ledger.emit('tool_call', { round, callId, tool: toolName, origin: 'adapter' });

      if (descriptor.risk === 'confirm') {
        ledger.emit('approval', { round, callId, tool: toolName, decision: 'pending' });
        let allowed = false;
        if (approve) {
          try {
            allowed = (await approve(Object.freeze({
              tool: toolName,
              manifestId: ownerId,
              permission: descriptor.permission,
              round,
              callId,
              arguments: structuredClone(clonedArgs),
              scope: structuredClone(taskScope)
            }))) === true;
          } catch {
            allowed = false;
          }
        }
        if (closed) fail('TASK_CLOSED', '任务已结束');
        ledger.emit('approval', { round, callId, tool: toolName, decision: allowed ? 'allow' : 'reject' });
        if (!allowed) fail('APPROVAL_DENIED', `调用 ${toolName} 未获批准`);
      } else {
        ledger.emit('approval', { round, callId, tool: toolName, decision: 'allow' });
      }

      const started = new Date(now());
      const startedAt = started.toISOString();
      const t0 = performance.now();
      let rawResult;
      let ok = true;
      let failure = null;
      try {
        const handler = record.tools[toolName];
        rawResult = await handler(structuredClone(clonedArgs), Object.freeze({
          ledgerId,
          scopeId,
          round,
          callId,
          permissions: Object.freeze([...granted]),
          scope: structuredClone(taskScope)
        }));
        rawResult = structuredClone(rawResult);
      } catch (error) {
        ok = false;
        failure = error;
      }
      const durationMs = Math.max(0, Math.round((performance.now() - t0) * 1000) / 1000);
      const endedAt = new Date(Math.max(now().getTime(), started.getTime())).toISOString();
      const receiptId = `${ledgerId}/receipt/${round}`;
      const receipt = Object.freeze({
        receiptId,
        callId,
        round,
        tool: toolName,
        ok,
        startedAt,
        endedAt,
        durationMs,
        arguments: structuredClone(clonedArgs),
        ...(ok ? { result: structuredClone(rawResult) } : {
          error: {
            code: typeof failure?.code === 'string' ? failure.code : 'TOOL_FAILED',
            message: typeof failure?.message === 'string' ? failure.message : '插件工具执行失败'
          }
        })
      });
      receipts.set(receiptId, receipt);

      ledger.emit('tool_result', {
        round,
        callId,
        receiptId,
        tool: toolName,
        ok,
        exitCode: null,
        timedOut: false,
        stopped: false
      });
      ledger.emit('verification', {
        round,
        callId,
        receiptId,
        tool: toolName,
        ok,
        level: 'receipt',
        code: ok ? null : 'TOOL_FAILED'
      });
      if (!ok) fail('TOOL_FAILED', `工具 ${toolName} 执行失败`, { receiptId });
      return structuredClone(rawResult);
    }

    function finish({ status = 'completed', code = null } = {}) {
      if (closed) fail('TASK_CLOSED', '任务已结束');
      if (!['completed', 'failed', 'paused', 'cancelled'].includes(status)) {
        fail('INVALID_TASK', '未知任务状态');
      }
      if (status === 'completed') {
        if (code !== null) fail('INVALID_TASK', 'completed 状态不能带错误码');
      } else if (typeof code !== 'string' || !code) {
        fail('INVALID_TASK', '非完成状态必须带错误码');
      }
      ledger.emit('verification', {
        ok: status === 'completed',
        level: 'task',
        code,
        outputChecked: false
      });
      ledger.emit('status', { status, code });
      closed = true;
      finalStatus = status;
      return Object.freeze({
        status,
        code,
        ledgerId,
        scopeId,
        events: ledger.events()
      });
    }

    function cancel() {
      if (closed) return false;
      return finish({ status: 'cancelled', code: 'CANCELLED' });
    }

    return Object.freeze({
      ledgerId,
      scopeId,
      invoke,
      finish,
      cancel,
      events: () => ledger.events(),
      getReceipt(receiptId) {
        if (typeof receiptId !== 'string') return null;
        const receipt = receipts.get(receiptId);
        return receipt ? structuredClone(receipt) : null;
      },
      get status() {
        return closed ? finalStatus : 'running';
      }
    });
  }

  return Object.freeze({
    hostApi,
    register,
    unregister,
    list: listManifests,
    listUi,
    createTask
  });
}