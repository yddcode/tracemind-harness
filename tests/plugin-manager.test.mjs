import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildPluginCatalog,
  summarizePlugin,
  validatePluginCatalog
} from '../packages/plugin-sdk/src/catalog.mjs';
import { PluginValidationError, validateManifest } from '../packages/plugin-sdk/src/manifest.mjs';
import { manifest as knowledgeManifest } from '../packages/plugin-sdk/examples/readonly-knowledge/plugin.mjs';
import { manifest as toolManifest } from '../packages/plugin-sdk/examples/notes-tool/plugin.mjs';
import { manifest as engineManifest } from '../packages/plugin-sdk/examples/local-engine/plugin.mjs';
import { createPluginRegistry, PluginStateError } from '../src/plugins/plugin-registry.js';
import { createMockBridge } from '../src/bridge/mock-bridge.js';
import { BridgeError } from '../src/bridge/host-bridge.js';
import {
  PERMISSION_LABELS,
  PLUGIN_FILTERS,
  PLUGIN_KIND_LABELS,
  filterPlugins,
  permissionLabel,
  pluginContributionCounts,
  pluginKindLabel,
  summarizePlugins
} from '../src/components/plugin-manager/plugin-data.js';

function allManifests() {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  bridge.close();
  return [...state.manifests, knowledgeManifest, toolManifest, engineManifest];
}

test('插件目录校验：拒绝重复 ID 与非法清单，摘要只含公开声明字段', () => {
  const manifests = allManifests();
  const catalog = buildPluginCatalog(manifests);
  assert.equal(catalog.length, 8);
  assert.ok(Object.isFrozen(catalog));
  assert.ok(Object.isFrozen(catalog[0]));
  assert.ok(Object.isFrozen(catalog[0].tools));
  assert.equal(new Set(catalog.map(item => item.kind)).size, 4);

  const knowledge = catalog.find(item => item.id === 'example.knowledge.readonly');
  assert.equal(knowledge.kind, 'knowledge');
  assert.deepEqual(knowledge.permissions, ['project.read']);
  assert.equal(knowledge.counts.tools, 1);
  assert.equal(knowledge.counts.knowledgeSources, 1);

  const notes = catalog.find(item => item.id === 'example.tool.notes');
  assert.equal(notes.kind, 'tool');
  assert.equal(notes.counts.tools, 2);
  assert.deepEqual(notes.tools.map(tool => tool.risk), ['read', 'confirm']);

  const engine = catalog.find(item => item.id === 'example.engine.local');
  assert.equal(engine.kind, 'engine');
  assert.equal(engine.counts.engines, 1);

  const ui = catalog.filter(item => item.kind === 'ui');
  assert.equal(ui.length, 5);
  assert.ok(ui.every(item => item.permissions.length === 0 && item.counts.ui === 1));

  assert.throws(() => validatePluginCatalog('not-array'), error => {
    assert.ok(error instanceof PluginValidationError);
    assert.equal(error.path, 'catalog');
    return true;
  });
  const duplicate = [...manifests, structuredClone(manifests[0])];
  assert.throws(() => validatePluginCatalog(duplicate), error => {
    assert.ok(error instanceof PluginValidationError);
    assert.match(error.message, /重复插件 ID/);
    return true;
  });
  const invalid = structuredClone(manifests[0]);
  invalid.schema = 'tracemind.plugin-manifest/v0';
  assert.throws(() => validatePluginCatalog([invalid]), error => {
    assert.ok(error instanceof PluginValidationError);
    assert.match(error.message, /^catalog\[0\]\./);
    assert.equal(error.path, 'manifest.schema');
    return true;
  });
  assert.equal(validateManifest(toolManifest).id, 'example.tool.notes');
  assert.equal(summarizePlugin(engineManifest).counts.engines, 1);
});

test('插件状态注册表：启停、未知 ID、非法状态与槽位过滤', () => {
  const manifests = allManifests();
  const registry = createPluginRegistry({ manifests });
  assert.equal(registry.list().length, 8);
  assert.ok(registry.list().every(item => item.enabled));
  assert.equal(registry.isEnabled('example.tool.notes'), true);
  assert.deepEqual(registry.setEnabled('example.tool.notes', false), { pluginId: 'example.tool.notes', enabled: false });
  assert.equal(registry.isEnabled('example.tool.notes'), false);
  assert.equal(registry.enabledManifests().length, 7);
  assert.equal(registry.slotRegistration().manifests.length, 5);
  assert.equal(registry.setEnabled('example.ui.knowledge', false).enabled, false);
  assert.equal(registry.slotRegistration().manifests.length, 4);
  assert.deepEqual(registry.slotRegistration().allowed.map(item => item.pluginId).sort(),
    ['example.ui.message', 'example.ui.settings', 'example.ui.sidebar', 'example.ui.task']);

  assert.throws(() => registry.setEnabled('missing.plugin', false), error => {
    assert.ok(error instanceof PluginStateError);
    assert.equal(error.code, 'UNKNOWN_PLUGIN');
    return true;
  });
  assert.throws(() => registry.setEnabled('example.tool.notes', 'false'), error => {
    assert.equal(error.code, 'INVALID_PLUGIN_STATE');
    return true;
  });
  assert.throws(() => createPluginRegistry({ manifests, disabled: ['missing.plugin'] }), error => {
    assert.equal(error.code, 'UNKNOWN_PLUGIN');
    return true;
  });
  const onlyUiOff = createPluginRegistry({ manifests, disabled: ['example.ui.knowledge'] });
  assert.equal(onlyUiOff.slotRegistration().manifests.length, 4);
  assert.equal(onlyUiOff.enabledManifests().length, 7);
});

test('Mock HostBridge 暴露插件目录，启停更新快照并过滤槽位注册', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const events = [];
  bridge.subscribeEvents(event => events.push(event));

  const snapshot = bridge.getSnapshot();
  assert.equal(snapshot.plugins.length, 8);
  assert.equal(snapshot.plugins.filter(plugin => plugin.kind === 'ui').length, 5);
  assert.equal(snapshot.plugins.filter(plugin => plugin.enabled).length, 8);
  assert.equal(bridge.getSlotState().manifests.length, 5);

  await assert.rejects(() => bridge.invoke('plugin.set-enabled', {}), error => {
    assert.ok(error instanceof BridgeError);
    assert.equal(error.code, 'INVALID_PLUGIN_ID');
    return true;
  });
  await assert.rejects(() => bridge.invoke('plugin.set-enabled', { pluginId: 'example.ui.knowledge' }), error => error.code === 'INVALID_PLUGIN_STATE');
  await assert.rejects(() => bridge.invoke('plugin.set-enabled', { pluginId: 'missing.plugin', enabled: false }), error => error.code === 'UNKNOWN_PLUGIN');

  const disabled = await bridge.invoke('plugin.set-enabled', { pluginId: 'example.ui.knowledge', enabled: false });
  assert.deepEqual(disabled, { pluginId: 'example.ui.knowledge', enabled: false });
  assert.equal(events.at(-1).type, 'snapshot');
  assert.equal(events.at(-1).reason, 'plugins');
  assert.equal(bridge.getSnapshot().plugins.find(plugin => plugin.id === 'example.ui.knowledge').enabled, false);
  const slotState = bridge.getSlotState();
  assert.equal(slotState.manifests.length, 4);
  assert.equal(slotState.allowed.length, 4);
  assert.ok(!slotState.manifests.some(manifest => manifest.id === 'example.ui.knowledge'));

  await bridge.invoke('plugin.set-enabled', { pluginId: 'example.knowledge.readonly', enabled: false });
  assert.equal(bridge.getSlotState().manifests.length, 4);
  assert.equal(bridge.getSnapshot().plugins.find(plugin => plugin.id === 'example.knowledge.readonly').enabled, false);

  for (const id of ['example.ui.sidebar', 'example.ui.task', 'example.ui.message', 'example.ui.settings']) {
    await bridge.invoke('plugin.set-enabled', { pluginId: id, enabled: false });
  }
  assert.equal(bridge.getSlotState().manifests.length, 0);
  assert.equal(bridge.getSlotState().allowed.length, 0);
  await bridge.invoke('plugin.set-enabled', { pluginId: 'example.ui.knowledge', enabled: true });
  assert.equal(bridge.getSlotState().manifests.length, 1);

  bridge.close();
  await assert.rejects(() => bridge.invoke('plugin.set-enabled', { pluginId: 'example.ui.knowledge', enabled: false }), error => error.code === 'BRIDGE_CLOSED');
});

test('插件管理器纯逻辑：标签、筛选、汇总与贡献计数', () => {
  assert.deepEqual(PLUGIN_FILTERS, ['all', 'knowledge', 'tool', 'engine', 'ui']);
  assert.equal(pluginKindLabel('knowledge'), '知识');
  assert.equal(pluginKindLabel('unknown'), 'unknown');
  assert.equal(permissionLabel('project.read'), '读取项目');
  assert.equal(permissionLabel('custom'), 'custom');
  assert.equal(PERMISSION_LABELS.network, '联网');
  assert.equal(PLUGIN_KIND_LABELS.tool, '工具');

  const plugins = [
    { id: 'a', kind: 'ui', enabled: true, tools: [], ui: [1], engines: [], knowledgeSources: [] },
    { id: 'b', kind: 'tool', enabled: false, tools: [1, 2], ui: [], engines: [], knowledgeSources: [] },
    { id: 'c', kind: 'ui', enabled: false, tools: [], ui: [1, 2], engines: [], knowledgeSources: [] }
  ];
  assert.equal(filterPlugins(plugins, 'all').length, 3);
  assert.deepEqual(filterPlugins(plugins, 'ui').map(item => item.id), ['a', 'c']);
  assert.throws(() => filterPlugins(plugins, 'bad'), /未知插件筛选/);
  const summary = summarizePlugins(plugins);
  assert.equal(summary.total, 3);
  assert.equal(summary.enabled, 1);
  assert.equal(summary.disabled, 2);
  assert.deepEqual(summary.byKind.ui, { total: 2, enabled: 1 });
  assert.deepEqual(summary.byKind.tool, { total: 1, enabled: 0 });
  assert.deepEqual(pluginContributionCounts(plugins[1]), { tools: 2, ui: 0, engines: 0, knowledgeSources: 0 });
  assert.deepEqual(pluginContributionCounts(plugins[2]), { tools: 0, ui: 2, engines: 0, knowledgeSources: 0 });
});

test('演示页与插件管理器源码包含目录、筛选与启停入口', () => {
  const html = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="plugin-demo"/);
  assert.match(html, /id="nav-plugins"/);
  assert.match(html, /id="plugin-list"/);
  assert.match(html, /id="plugin-filters"/);
  assert.match(html, /id="slot-manage"/);
  const source = readFileSync(new URL('../src/components/plugin-manager/plugin-manager.js', import.meta.url), 'utf8');
  assert.match(source, /plugin\.set-enabled/);
  assert.match(source, /aria-pressed/);
  assert.match(source, /filterPlugins\(plugins, filter\)/);
  const demo = readFileSync(new URL('../demo/demo.js', import.meta.url), 'utf8');
  assert.match(demo, /createPluginManager/);
  assert.match(demo, /nav-plugins/);
  assert.match(demo, /没有启用的界面插件贡献/);
});