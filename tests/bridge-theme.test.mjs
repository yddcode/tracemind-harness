import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BRIDGE_ACTIONS,
  BridgeError,
  UI_BRIDGE_VERSION,
  assertBridge,
  formatNoticeText
} from '../src/bridge/host-bridge.js';
import { createMockBridge } from '../src/bridge/mock-bridge.js';
import { THEME_STORAGE_KEY, createThemeController, resolveTheme } from '../src/theme/theme.js';
import { validateAgentEvent } from '../packages/plugin-sdk/src/events.mjs';

test('HostBridge 契约校验版本、方法与快照字段', () => {
  assert.equal(UI_BRIDGE_VERSION, 'tracemind.ui-bridge/v1');
  assert.deepEqual([...BRIDGE_ACTIONS], [
    'session.submit', 'project.select', 'model.select', 'reasoning.select',
    'models.refresh-local', 'settings.open', 'plugin.set-enabled'
  ]);
  assert.throws(() => assertBridge(null), /bridge 必须是对象/);
  assert.throws(() => assertBridge({}), /缺少方法/);
  const bridge = createMockBridge({ delayMs: 0 });
  assert.equal(assertBridge(bridge), bridge);
  const snapshot = bridge.getSnapshot();
  assert.equal(snapshot.version, UI_BRIDGE_VERSION);
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.models[0]));
  assert.equal(snapshot.projects.length, 2);
  assert.equal(snapshot.models.length, 4);
  assert.ok(snapshot.models.some(model => model.online === false));
  assert.ok(snapshot.models.some(model => model.needsReview === true));
  assert.equal(snapshot.reasoningEfforts.length, 3);
  assert.equal(snapshot.plugins.length, 8);
  assert.ok(snapshot.plugins.every(plugin => plugin.enabled === true));
  assert.equal(formatNoticeText({ message: '  提示  ' }), '提示');
  assert.equal(formatNoticeText(null), '');
  bridge.close();
});

test('HostBridge 动作：模型、思考档位、项目、刷新与设置', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const events = [];
  const unsubscribe = bridge.subscribeEvents(event => events.push(event));

  await assert.rejects(() => bridge.invoke('model.select', { modelId: 'missing' }), error => {
    assert.ok(error instanceof BridgeError);
    assert.equal(error.code, 'UNKNOWN_MODEL');
    return true;
  });
  await assert.rejects(() => bridge.invoke('model.select', { modelId: 'cloud-preview' }), error => {
    assert.equal(error.code, 'MODEL_OFFLINE');
    return true;
  });
  await bridge.invoke('model.select', { modelId: 'gateway-balanced' });
  assert.equal(bridge.getSnapshot().selectedModel, 'gateway-balanced');
  assert.equal(events.at(-1).type, 'snapshot');
  assert.equal(events.at(-1).reason, 'model');

  await assert.rejects(() => bridge.invoke('reasoning.select', { effortId: 'max' }), error => error.code === 'UNKNOWN_REASONING');
  await bridge.invoke('reasoning.select', { effortId: 'high' });
  assert.equal(bridge.getSnapshot().reasoningEffort, 'high');

  await assert.rejects(() => bridge.invoke('project.select', { projectId: 'missing' }), error => error.code === 'UNKNOWN_PROJECT');
  await bridge.invoke('project.select', { projectId: 'demo-notes' });
  assert.equal(bridge.getSnapshot().project.id, 'demo-notes');
  assert.equal(bridge.getSnapshot().project.selectedCount, 4);

  const refreshed = await bridge.invoke('models.refresh-local', {});
  assert.equal(refreshed.found, 1);
  assert.equal(events.at(-1).type, 'notice');
  assert.match(events.at(-1).message, /合成本机模型检测完成/);

  assert.deepEqual(await bridge.invoke('settings.open', {}), { opened: true });
  await assert.rejects(() => bridge.invoke('does.not.exist', {}), error => error.code === 'UNSUPPORTED_ACTION');
  await assert.rejects(() => bridge.invoke('model.select', 'not-object'), error => error.code === 'INVALID_PAYLOAD');

  unsubscribe();
  const count = events.length;
  await bridge.invoke('model.select', { modelId: 'local-qwen' });
  assert.equal(events.length, count);

  await bridge.invoke('model.select', { modelId: 'cloud-preview' }).catch(() => {});
  bridge.close();
});

test('HostBridge 合成提交不访问网络并返回脱敏步骤', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const events = [];
  bridge.subscribeEvents(event => events.push(event));

  await assert.rejects(() => bridge.invoke('session.submit', { text: '   ' }), error => error.code === 'EMPTY_PROMPT');
  await assert.rejects(
    () => bridge.invoke('session.submit', { text: '你好', modelId: 'cloud-preview' }),
    error => error.code === 'MODEL_OFFLINE'
  );

  const result = await bridge.invoke('session.submit', {
    text: '总结这份合成手册',
    modelId: 'local-qwen',
    reasoningEffort: 'low',
    mode: 'deep',
    toggles: { search: true, verify: true, code: false, web: false, academic: false },
    projectId: 'demo-project',
    research: { rounds: 3, budget: 10 }
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.synthetic, true);
  assert.match(result.taskId, /^demo-task-\d+$/);
  assert.deepEqual(result.toggles, ['search', 'verify']);
  assert.equal(result.mode, 'deep');
  assert.equal(result.steps.length, 2);
  assert.ok(result.steps.every(step => step.state === '回执已核验'));
  assert.match(result.answer, /没有读取本机文件、没有访问网络/);
  assert.ok(events.some(event => event.type === 'task.finished' && event.taskId === result.taskId));
  bridge.close();
});

test('HostBridge 槽位状态可被 SDK 校验，关闭后明确失败', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  assert.equal(state.scopeId, 'demo-scope');
  assert.equal(state.ledgerId, 'demo-ledger');
  for (const event of state.events) validateAgentEvent(event);
  assert.ok(state.manifests.every(manifest => manifest.kind === 'ui'));

  bridge.close();
  assert.throws(() => bridge.getSnapshot(), error => error instanceof BridgeError && error.code === 'BRIDGE_CLOSED');
  await assert.rejects(() => bridge.invoke('settings.open', {}), error => error.code === 'BRIDGE_CLOSED');
  assert.throws(() => bridge.getSlotState(), error => error.code === 'BRIDGE_CLOSED');
});

test('主题控制器：解析偏好、持久化与销毁', () => {
  assert.equal(resolveTheme({ stored: 'light', prefersDark: true }), 'light');
  assert.equal(resolveTheme({ stored: 'dark', prefersDark: false }), 'dark');
  assert.equal(resolveTheme({ stored: 'invalid', prefersDark: true }), 'dark');
  assert.equal(resolveTheme({ stored: null, prefersDark: false }), 'light');
  assert.equal(THEME_STORAGE_KEY, 'tracemind-ui-theme');

  const store = new Map();
  const storage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value)
  };
  const root = { dataset: {}, style: {} };
  const listeners = new Map();
  const toggle = {
    dataset: {},
    attributes: {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  const controller = createThemeController({
    root,
    toggle,
    storage,
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  });
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(toggle.attributes['aria-label'], '切换到浅色主题');
  controller.toggle();
  assert.equal(root.dataset.theme, 'light');
  assert.equal(store.get(THEME_STORAGE_KEY), 'light');
  assert.equal(toggle.attributes['aria-label'], '切换到深色主题');
  controller.destroy();
  assert.equal(listeners.size, 0);
});