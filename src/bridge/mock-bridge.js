import {
  UI_BRIDGE_VERSION,
  BridgeError,
  assertBridge
} from './host-bridge.js';
import { PLUGIN_MANIFEST_SCHEMA, PLUGIN_API_VERSION } from '../../packages/plugin-sdk/src/constants.mjs';
import { manifest as knowledgeManifest } from '../../packages/plugin-sdk/examples/readonly-knowledge/plugin.mjs';
import { manifest as toolManifest } from '../../packages/plugin-sdk/examples/notes-tool/plugin.mjs';
import { manifest as engineManifest } from '../../packages/plugin-sdk/examples/local-engine/plugin.mjs';
import { createPluginRegistry } from '../plugins/plugin-registry.js';

const SLOT_DEFINITIONS = Object.freeze([
  { slot: 'sidebar.item', key: 'sidebar', id: 'example-sidebar-entry', title: '资料工作台入口', order: 10, entry: './sidebar.js' },
  { slot: 'knowledge.panel', key: 'knowledge', id: 'example-knowledge-panel', title: '资料空间面板', order: 20, entry: './knowledge.js' },
  { slot: 'task.panel', key: 'task', id: 'example-task-panel', title: '任务进度面板', order: 30, entry: './task.js' },
  { slot: 'message.card', key: 'message', id: 'example-message-card', title: '回执卡片', order: 40, entry: './message.js' },
  { slot: 'settings.section', key: 'settings', id: 'example-settings-section', title: '隐私说明区', order: 50, entry: './settings.js' }
]);

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

function slotFixtures() {
  const manifests = SLOT_DEFINITIONS.map(def => ({
    schema: PLUGIN_MANIFEST_SCHEMA,
    apiVersion: PLUGIN_API_VERSION,
    id: `example.ui.${def.key}`,
    name: `${def.title}（合成示例）`,
    version: '0.1.0',
    kind: 'ui',
    description: `挂载到 ${def.slot} 的合成 UI 插件清单。`,
    permissions: [],
    contributes: {
      ui: [{ id: def.id, slot: def.slot, title: def.title, entry: def.entry, order: def.order }]
    }
  }));
  const allowed = SLOT_DEFINITIONS.map(def => ({
    pluginId: `example.ui.${def.key}`,
    slot: def.slot,
    id: def.id,
    entry: def.entry
  }));
  return { manifests, allowed };
}

function catalogManifests() {
  const { manifests } = slotFixtures();
  return [
    ...manifests,
    structuredClone(knowledgeManifest),
    structuredClone(toolManifest),
    structuredClone(engineManifest)
  ];
}

export function createMockBridge({ delayMs = 120 } = {}) {
  let seq = 0;
  let closed = false;
  const listeners = new Set();
  const pluginRegistry = createPluginRegistry({ manifests: catalogManifests() });
  const state = {
    projects: [
      { id: 'demo-project', name: '界面壳演示项目', sourceCount: 2 },
      { id: 'demo-notes', name: '合成资料集', sourceCount: 4 }
    ],
    projectId: 'demo-project',
    models: [
      {
        id: 'builtin-fast',
        label: '本机规则 · 快速',
        provider: 'builtin',
        group: '本机',
        description: '不调用外部模型的本地规则路径，适合演示离线界面与确定性操作。',
        caption: '离线可用',
        rate: 0,
        contextLength: 32768,
        online: true,
        needsReview: false,
        reasoning: false
      },
      {
        id: 'local-qwen',
        label: 'Qwen 3.5 9B (Mock)',
        provider: 'local-engine',
        group: '本机模型',
        description: '由宿主经 HostBridge 发现的合成本机模型条目，界面不直接访问引擎端口。',
        caption: '示例本机引擎',
        rate: 0,
        contextLength: 262144,
        online: true,
        needsReview: false,
        reasoning: true
      },
      {
        id: 'gateway-balanced',
        label: '网关模型 · 均衡',
        provider: 'gateway',
        group: '模型网关',
        description: '通用网关模型示例。倍率和可用状态由宿主提供，提交前是否确认也由宿主策略决定。',
        caption: '通用网关',
        rate: 0.25,
        contextLength: 128000,
        online: true,
        needsReview: true,
        reasoning: true,
        promo: '演示'
      },
      {
        id: 'cloud-preview',
        label: 'Cloud Preview (Mock)',
        provider: 'cloud',
        group: '云端服务',
        description: '用于演示离线/需确认标签与说明文案的合成云端模型，不会发起任何网络请求。',
        caption: '合成条目',
        rate: 0.1,
        contextLength: 64000,
        online: false,
        needsReview: true,
        reasoning: true
      }
    ],
    selectedModel: 'local-qwen',
    reasoningEfforts: [
      { id: 'low', label: '快速' },
      { id: 'medium', label: '标准' },
      { id: 'high', label: '深度' }
    ],
    reasoningEffort: 'low',
    capabilities: {
      search: true,
      verify: true,
      code: true,
      web: true,
      academic: true
    }
  };

  function snapshot() {
    const project = state.projects.find(item => item.id === state.projectId) || state.projects[0];
    return freeze({
      version: UI_BRIDGE_VERSION,
      project: { ...project, selectedCount: project.sourceCount },
      projects: state.projects.map(item => ({ ...item })),
      models: state.models.map(item => ({ ...item })),
      selectedModel: state.selectedModel,
      reasoningEfforts: state.reasoningEfforts.map(item => ({ ...item })),
      reasoningEffort: state.reasoningEffort,
      capabilities: { ...state.capabilities },
      plugins: pluginRegistry.list()
    });
  }

  function emit(event) {
    const frozen = freeze(structuredClone(event));
    for (const listener of listeners) {
      try {
        listener(frozen);
      } catch {
        // A faulty subscriber must not break the mock host loop.
      }
    }
  }

  function ensureOpen() {
    if (closed) throw new BridgeError('BRIDGE_CLOSED', 'HostBridge 已关闭');
  }

  function wait() {
    if (!delayMs) return Promise.resolve();
    return new Promise(resolve => setTimeout(resolve, delayMs));
  }

  const bridge = {
    getSnapshot() {
      ensureOpen();
      return snapshot();
    },

    subscribeEvents(listener) {
      ensureOpen();
      if (typeof listener !== 'function') throw new TypeError('listener 必须是函数');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async invoke(actionId, payload = {}) {
      ensureOpen();
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new BridgeError('INVALID_PAYLOAD', 'payload 必须是对象');
      }
      await wait();
      ensureOpen();
      switch (actionId) {
        case 'model.select': {
          const model = state.models.find(item => item.id === payload.modelId);
          if (!model) throw new BridgeError('UNKNOWN_MODEL', '未知模型');
          if (!model.online) throw new BridgeError('MODEL_OFFLINE', '该模型当前不可用');
          state.selectedModel = model.id;
          emit({ type: 'snapshot', reason: 'model' });
          return { selectedModel: state.selectedModel };
        }
        case 'reasoning.select': {
          const effort = state.reasoningEfforts.find(item => item.id === payload.effortId);
          if (!effort) throw new BridgeError('UNKNOWN_REASONING', '未知思考档位');
          state.reasoningEffort = effort.id;
          emit({ type: 'snapshot', reason: 'reasoning' });
          return { reasoningEffort: state.reasoningEffort };
        }
        case 'project.select': {
          const project = state.projects.find(item => item.id === payload.projectId);
          if (!project) throw new BridgeError('UNKNOWN_PROJECT', '未知项目');
          state.projectId = project.id;
          emit({ type: 'snapshot', reason: 'project' });
          return { projectId: state.projectId };
        }
        case 'models.refresh-local': {
          const count = state.models.filter(item => item.provider === 'local-engine' && item.online).length;
          emit({ type: 'notice', level: 'info', message: `合成本机模型检测完成：${count} 个可用条目。` });
          return { found: count };
        }
        case 'settings.open':
          return { opened: true };
        case 'plugin.set-enabled': {
          if (typeof payload.pluginId !== 'string' || !payload.pluginId.trim()) {
            throw new BridgeError('INVALID_PLUGIN_ID', '缺少插件 ID');
          }
          if (typeof payload.enabled !== 'boolean') {
            throw new BridgeError('INVALID_PLUGIN_STATE', 'enabled 必须是布尔值');
          }
          let result;
          try {
            result = pluginRegistry.setEnabled(payload.pluginId, payload.enabled);
          } catch (error) {
            if (error?.code === 'UNKNOWN_PLUGIN') throw new BridgeError('UNKNOWN_PLUGIN', error.message);
            throw error;
          }
          emit({ type: 'snapshot', reason: 'plugins' });
          return result;
        }
        case 'session.submit': {
          const text = typeof payload.text === 'string' ? payload.text.trim() : '';
          if (!text) throw new BridgeError('EMPTY_PROMPT', '请输入问题');
          const model = state.models.find(item => item.id === (payload.modelId || state.selectedModel));
          if (model && !model.online) throw new BridgeError('MODEL_OFFLINE', '该模型当前不可用');
          seq += 1;
          const toggles = Object.entries(payload.toggles || {})
            .filter(([, active]) => active === true)
            .map(([name]) => name);
          const result = {
            taskId: `demo-task-${seq}`,
            status: 'completed',
            synthetic: true,
            answer: `这是合成演示回答：界面已把问题经 HostBridge 交给模拟宿主处理（模型：${model?.label || '未选择'}）。本演示没有读取本机文件、没有访问网络，也不代表真实任务执行结果。`,
            steps: [
              { tool: 'knowledge.search', risk: 'read', state: '回执已核验' },
              { tool: 'document.cite', risk: 'read', state: '回执已核验' }
            ],
            toggles,
            mode: typeof payload.mode === 'string' ? payload.mode : 'quick'
          };
          emit({ type: 'task.finished', taskId: result.taskId, status: 'completed' });
          return result;
        }
        default:
          throw new BridgeError('UNSUPPORTED_ACTION', `未登记的 HostBridge 动作：${actionId}`);
      }
    },

    getSlotState() {
      ensureOpen();
      const fixtures = pluginRegistry.slotRegistration();
      const scopeId = 'demo-scope';
      const ledgerId = 'demo-ledger';
      const events = [
        { schema: 'tracemind.agent-event/v1', ledgerId, scopeId, seq: 1, type: 'plan', origin: 'test', mode: 'readonly', resumed: false, requiredCount: 1, selectedCount: 2 },
        { schema: 'tracemind.agent-event/v1', ledgerId, scopeId, seq: 2, type: 'tool_call', round: 1, callId: 'call-1', tool: 'knowledge.search', origin: 'test' },
        { schema: 'tracemind.agent-event/v1', ledgerId, scopeId, seq: 3, type: 'tool_result', round: 1, callId: 'call-1', receiptId: 'receipt-1', tool: 'knowledge.search', ok: true, exitCode: 0, timedOut: false, stopped: false },
        { schema: 'tracemind.agent-event/v1', ledgerId, scopeId, seq: 4, type: 'verification', ok: true, level: 'receipt', code: null, round: 1, callId: 'call-1', receiptId: 'receipt-1', tool: 'knowledge.search' },
        { schema: 'tracemind.agent-event/v1', ledgerId, scopeId, seq: 5, type: 'status', status: 'completed', code: null }
      ];
      return freeze({
        ...fixtures,
        scopeId,
        ledgerId,
        selected: ['示例手册.md', '界面壳说明.md'],
        events
      });
    },

    close() {
      closed = true;
      listeners.clear();
    }
  };

  return assertBridge(bridge);
}