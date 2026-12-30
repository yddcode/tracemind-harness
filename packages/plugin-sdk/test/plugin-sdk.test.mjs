import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_EVENT_SCHEMA,
  PLUGIN_API_VERSION,
  PLUGIN_MANIFEST_SCHEMA,
  PluginHostError,
  PluginValidationError,
  createPluginHost,
  listUiContributions,
  summarizePlugin,
  validateAgentEvent,
  validateManifest,
  validatePluginCatalog
} from '../index.mjs';
import { manifest as knowledgeManifest, createReadonlyKnowledgePlugin } from '../examples/readonly-knowledge/plugin.mjs';
import { manifest as notesManifest, createNotesToolPlugin } from '../examples/notes-tool/plugin.mjs';
import { manifest as uiManifest, createKnowledgePanelUiPlugin } from '../examples/ui-knowledge-panel/plugin.mjs';
import { manifest as engineManifest, createLocalEngineDescriptorPlugin } from '../examples/local-engine/plugin.mjs';

const PACKAGE_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

function clone(value) {
  return structuredClone(value);
}

function toolPlugin({ id = 'example.tool.confirm', permissions = ['project.read', 'project.write'], writeCalls = { count: 0 } } = {}) {
  return {
    manifest: {
      schema: PLUGIN_MANIFEST_SCHEMA,
      apiVersion: PLUGIN_API_VERSION,
      id,
      name: '确认工具测试插件',
      version: '0.1.0',
      kind: 'tool',
      description: '用于验证权限与审批边界的合成工具插件。',
      permissions,
      contributes: {
        tools: [
          {
            name: 'example_read_note',
            description: '读取合成笔记。',
            risk: 'read',
            permission: 'project.read',
            parameters: { type: 'object', properties: {} }
          },
          {
            name: 'example_write_note',
            description: '写入合成笔记，必须逐次批准。',
            risk: 'confirm',
            permission: 'project.write',
            parameters: {
              type: 'object',
              properties: { text: { type: 'string' } },
              additionalProperties: false
            }
          }
        ]
      }
    },
    tools: {
      async example_read_note() {
        return { note: '合成只读内容' };
      },
      async example_write_note(args) {
        writeCalls.count += 1;
        return { written: args.text, privateResult: '不应该进入公开事件' };
      }
    }
  };
}

test('示例清单、Schema 与 UI 槽位校验通过', () => {
  for (const [filename, id] of [
    ['plugin-manifest.schema.json', 'urn:tracemind:schema:plugin-manifest:v1'],
    ['agent-event.schema.json', 'urn:tracemind:schema:agent-event:v1']
  ]) {
    const schema = JSON.parse(readFileSync(join(PACKAGE_DIR, 'schema', filename), 'utf8'));
    assert.equal(schema.$id, id);
    assert.equal(schema.type, 'object');
  }
  const validated = [knowledgeManifest, notesManifest, uiManifest, engineManifest].map(validateManifest);
  assert.deepEqual(validated.map(manifest => manifest.kind), ['knowledge', 'tool', 'ui', 'engine']);
  assert.ok(Object.isFrozen(validated[0]));
  assert.ok(Object.isFrozen(validated[0].contributes.tools[0]));

  const host = createPluginHost();
  host.register(createReadonlyKnowledgePlugin());
  host.register(createNotesToolPlugin());
  host.register(createKnowledgePanelUiPlugin());
  host.register(createLocalEngineDescriptorPlugin());
  assert.equal(host.list().length, 4);
  assert.deepEqual(host.list({ kind: 'tool' }).map(manifest => manifest.id), ['example.tool.notes']);
  assert.deepEqual(host.list({ kind: 'ui' }).map(manifest => manifest.id), ['example.ui.knowledge-panel']);
  const panels = host.listUi('knowledge.panel');
  assert.equal(panels.length, 1);
  assert.equal(panels[0].pluginId, 'example.ui.knowledge-panel');
  assert.equal(panels[0].title, '资料空间');
  assert.equal(panels[0].order, 50);
  assert.deepEqual(host.listUi('settings.section'), []);
  assert.throws(() => host.listUi('unknown.slot'), /未知 UI 槽位/);
  assert.deepEqual(listUiContributions(validated, 'knowledge.panel').map(item => item.id), ['example-knowledge-panel']);
});

test('插件目录辅助：校验重复 ID 并生成只读公开摘要', () => {
  const catalog = validatePluginCatalog([knowledgeManifest, notesManifest, engineManifest]);
  assert.equal(catalog.length, 3);
  assert.ok(Object.isFrozen(catalog));
  const summary = summarizePlugin(notesManifest);
  assert.equal(summary.counts.tools, 2);
  assert.deepEqual(summary.permissions, ['project.read', 'project.write']);
  assert.ok(Object.isFrozen(summary));
  assert.equal('tools' in summary && typeof summary.tools[0] === 'object', true);
  assert.throws(() => validatePluginCatalog([knowledgeManifest, clone(knowledgeManifest)]), /重复插件 ID/);
  assert.throws(() => validatePluginCatalog('bad'), error => error instanceof PluginValidationError);
});

test('清单校验拒绝未知字段、重复权限、非法工具绑定与越界 UI 入口', () => {
  const base = clone(knowledgeManifest);
  const invalidCases = [
    ['错误 schema', manifest => { manifest.schema = 'tracemind.plugin-manifest/v2'; }],
    ['未知顶层字段', manifest => { manifest.extra = true; }],
    ['非法版本', manifest => { manifest.version = '0.1'; }],
    ['未知权限', manifest => { manifest.permissions.push('fs.admin'); }],
    ['重复权限', manifest => { manifest.permissions.push('project.read'); }],
    ['知识插件越权', manifest => {
      manifest.permissions.push('process.exec');
      manifest.contributes.tools[0].risk = 'confirm';
      manifest.contributes.tools[0].permission = 'process.exec';
    }],
    ['工具权限未声明', manifest => { manifest.permissions = []; }],
    ['只读工具绑定写权限', manifest => {
      manifest.permissions = ['project.read', 'project.write'];
      manifest.contributes.tools[0].permission = 'project.write';
    }],
    ['重复工具名', manifest => { manifest.contributes.tools.push(clone(manifest.contributes.tools[0])); }],
    ['缺少工具和知识源', manifest => { manifest.contributes = {}; }]
  ];
  for (const [label, mutate] of invalidCases) {
    const manifest = clone(base);
    mutate(manifest);
    assert.throws(() => validateManifest(manifest), error => {
      assert.ok(error instanceof PluginValidationError, label);
      assert.equal(error.code, 'INVALID_MANIFEST', label);
      assert.ok(error.path, label);
      return true;
    }, label);
  }
  const badUi = clone(uiManifest);
  badUi.contributes.ui[0].entry = '../escape.js';
  assert.throws(() => validateManifest(badUi), /相对路径/);
  badUi.contributes.ui[0].entry = '/abs/panel.js';
  assert.throws(() => validateManifest(badUi), /相对路径/);
  badUi.contributes.ui[0].entry = './panel.js';
  badUi.contributes.ui[0].slot = 'hidden.overlay';
  assert.throws(() => validateManifest(badUi), /未知 UI 槽位/);
  const badUiPermissions = clone(uiManifest);
  badUiPermissions.permissions = ['project.read'];
  assert.throws(() => validateManifest(badUiPermissions), /UI 插件不得直接声明宿主权限/);
  const badEngine = clone(engineManifest);
  badEngine.contributes.engines[0].transport = 'p2p';
  assert.throws(() => validateManifest(badEngine), /transport/);
});

test('公开事件校验拦截原始参数、正文、凭据、错误序号与伪造枚举', () => {
  const base = {
    schema: AGENT_EVENT_SCHEMA,
    ledgerId: 'ledger-test',
    scopeId: 'scope-test',
    seq: 1,
    type: 'plan',
    origin: 'adapter',
    mode: 'readonly',
    resumed: false,
    requiredCount: 0
  };
  assert.ok(Object.isFrozen(validateAgentEvent(base)));
  for (const key of ['args', 'arguments', 'content', 'text', 'apiKey', 'token', 'receipt']) {
    assert.throws(() => validateAgentEvent({ ...base, [key]: 'leak' }), /公开事件不得包含/, key);
  }
  assert.throws(() => validateAgentEvent({ ...base, seq: 0 }), /正整数/);
  assert.throws(() => validateAgentEvent({ ...base, schema: 'tracemind.agent-event/v2' }), /schema/);
  assert.throws(() => validateAgentEvent({ ...base, type: 'unknown' }), /未知事件类型/);
  assert.throws(() => validateAgentEvent({ ...base, mode: 'project-auto' }), /readonly\/confirm/);
  assert.throws(() => validateAgentEvent({
    schema: AGENT_EVENT_SCHEMA,
    ledgerId: 'l',
    scopeId: 's',
    seq: 2,
    type: 'artifact',
    round: 1,
    callId: 'c',
    receiptId: 'r',
    tool: 'write_file',
    size: 12,
    sha256: 'not-a-sha'
  }), /sha256/);
  assert.throws(() => validateAgentEvent({
    schema: AGENT_EVENT_SCHEMA,
    ledgerId: 'l',
    scopeId: 's',
    seq: 2,
    type: 'approval',
    round: 1,
    callId: 'c',
    tool: 'write_file',
    decision: 'maybe'
  }), /pending\/allow\/reject/);
});

test('参考宿主：只读工具自动放行，公开事件不泄露参数/结果，私密回执可克隆', async () => {
  const host = createPluginHost();
  host.register(createReadonlyKnowledgePlugin());
  const task = host.createTask({
    goal: '查找示例手册',
    mode: 'readonly',
    permissions: ['project.read'],
    scope: {
      sources: [
        { sourceId: 'manual-1', relativePath: 'manual/install.md', version: 'v1', title: '示例安装手册', locator: 'L12' }
      ]
    }
  });
  const result = await task.invoke('example_search_sources', { query: '安装' });
  assert.equal(result.scopeId, task.scopeId);
  assert.deepEqual(result.matches, [
    { sourceId: 'manual-1', relativePath: 'manual/install.md', version: 'v1', title: '示例安装手册', locator: 'L12' }
  ]);
  assert.equal(task.status, 'running');
  const done = task.finish();
  assert.equal(done.status, 'completed');
  assert.deepEqual(done.events.map(event => event.type),
    ['plan', 'tool_call', 'approval', 'tool_result', 'verification', 'verification', 'status']);
  for (const event of done.events) validateAgentEvent(event);
  const publicJson = JSON.stringify(done.events);
  assert.ok(!publicJson.includes('安装'));
  assert.ok(!publicJson.includes('manual/install.md'));
  const receiptEvent = done.events.find(event => event.type === 'tool_result');
  const receipt = task.getReceipt(receiptEvent.receiptId);
  assert.equal(receipt.ok, true);
  assert.deepEqual(receipt.arguments, { query: '安装' });
  assert.equal(receipt.result.matches.length, 1);
  receipt.arguments.query = 'mutated';
  assert.equal(task.getReceipt(receiptEvent.receiptId).arguments.query, '安装');
  await assert.rejects(() => task.invoke('example_search_sources', {}), error => error.code === 'TASK_CLOSED');
});

test('参考宿主：未授权、只读调用确认工具、未批准均在 handler 前拒绝且无虚构回执', async () => {
  const calls = { count: 0 };
  const host = createPluginHost();
  host.register(toolPlugin({ writeCalls: calls }));

  // 未授权权限
  const noGrant = host.createTask({ goal: '只读任务', mode: 'readonly', permissions: [] });
  await assert.rejects(() => noGrant.invoke('example_read_note', {}), error => error.code === 'TOOL_DENIED');
  assert.deepEqual(noGrant.events().map(event => event.type), ['plan']);

  // 只读模式拒绝确认类工具，即使声明了权限
  const readonlyWithGrant = host.createTask({
    goal: '只读任务', mode: 'readonly', permissions: ['project.read', 'project.write']
  });
  await assert.rejects(() => readonlyWithGrant.invoke('example_write_note', { text: 'x' }),
    error => error.code === 'TOOL_DENIED');
  assert.equal(calls.count, 0);
  assert.deepEqual(readonlyWithGrant.events().map(event => event.type), ['plan']);

  // 确认模式未授权
  const noWriteGrant = host.createTask({ goal: '确认任务', mode: 'confirm', permissions: ['project.read'] });
  await assert.rejects(() => noWriteGrant.invoke('example_write_note', { text: 'x' }),
    error => error.code === 'TOOL_DENIED');
  assert.equal(calls.count, 0);

  // 确认模式，但审批回调返回 false：出现 pending/reject，无 tool_result
  let approvalSeen = null;
  const denied = host.createTask({
    goal: '确认任务',
    mode: 'confirm',
    permissions: ['project.write'],
    approve(request) {
      approvalSeen = request;
      return false;
    }
  });
  await assert.rejects(() => denied.invoke('example_write_note', { text: 'private' }),
    error => error.code === 'APPROVAL_DENIED');
  assert.equal(calls.count, 0);
  assert.equal(approvalSeen.tool, 'example_write_note');
  assert.deepEqual(approvalSeen.arguments, { text: 'private' });
  const deniedTypes = denied.events().map(event => event.type);
  assert.deepEqual(deniedTypes, ['plan', 'tool_call', 'approval', 'approval']);
  assert.ok(!deniedTypes.includes('tool_result'));
  assert.equal(denied.events().at(-1).decision, 'reject');
  denied.events().forEach(event => validateAgentEvent(event));

  // 确认模式，明确批准后执行
  const allowed = host.createTask({
    goal: '确认任务',
    mode: 'confirm',
    permissions: ['project.write'],
    approve: request => request.tool === 'example_write_note' && request.permission === 'project.write'
  });
  const result = await allowed.invoke('example_write_note', { text: 'approved' });
  assert.equal(calls.count, 1);
  assert.deepEqual(result, { written: 'approved', privateResult: '不应该进入公开事件' });
  const completed = allowed.finish();
  assert.equal(completed.status, 'completed');
  assert.deepEqual(completed.events.map(event => event.type),
    ['plan', 'tool_call', 'approval', 'approval', 'tool_result', 'verification', 'verification', 'status']);
  assert.ok(!JSON.stringify(completed.events).includes('approved'));
  assert.ok(!JSON.stringify(completed.events).includes('不应该进入公开事件'));
  completed.events.forEach(event => validateAgentEvent(event));
});

test('参考宿主：未知工具、重复注册、同名工具、工具范围与 secrets 权限均被拒绝', async () => {
  const host = createPluginHost();
  host.register(createReadonlyKnowledgePlugin());
  assert.throws(() => host.register(createReadonlyKnowledgePlugin()), error => error.code === 'DUPLICATE_PLUGIN');
  const duplicateTool = toolPlugin({ id: 'example.tool.same-name' });
  duplicateTool.manifest.contributes.tools = duplicateTool.manifest.contributes.tools.slice(0, 1);
  duplicateTool.manifest.contributes.tools[0].name = 'example_search_sources';
  duplicateTool.tools = { example_search_sources: duplicateTool.tools.example_read_note };
  assert.throws(() => host.register(duplicateTool), error => error.code === 'DUPLICATE_TOOL');

  const mismatch = toolPlugin({ id: 'example.tool.mismatch' });
  mismatch.tools.example_read_note = 'not-a-function';
  assert.throws(() => host.register(mismatch), error => error.code === 'TOOL_HANDLER_MISMATCH');

  assert.throws(() => host.createTask({
    goal: '不允许的秘密权限',
    mode: 'confirm',
    permissions: ['secrets']
  }), error => error.code === 'PERMISSION_UNSUPPORTED');

  const scoped = host.createTask({
    goal: '工具白名单',
    mode: 'readonly',
    permissions: ['project.read'],
    tools: ['another_tool']
  });
  await assert.rejects(() => scoped.invoke('example_search_sources', {}), error => error.code === 'TOOL_DENIED');
  await assert.rejects(() => host.createTask({
    goal: '未知工具',
    mode: 'readonly',
    permissions: ['project.read']
  }).invoke('no_such_tool', {}), error => error.code === 'UNKNOWN_TOOL');
  await assert.rejects(() => host.createTask({
    goal: '坏参数',
    mode: 'readonly',
    permissions: ['project.read']
  }).invoke('example_search_sources', 'text'), error => error.code === 'INVALID_ARGUMENTS');
  assert.ok(host.unregister('example.knowledge.readonly'));
  assert.equal(host.unregister('example.knowledge.readonly'), false);
  assert.equal(host.list().length, 0);
});

test('参考宿主：handler 异常产生失败回执且不泄露原始错误到公开事件', async () => {
  const host = createPluginHost();
  const plugin = toolPlugin({ id: 'example.tool.failure', permissions: ['project.read'] });
  plugin.manifest.contributes.tools = [plugin.manifest.contributes.tools[0]];
  plugin.tools = {
    async example_read_note() {
      throw Object.assign(new Error('private-error-body'), { code: 'SYNTHETIC_FAILURE' });
    }
  };
  host.register(plugin);
  const task = host.createTask({ goal: '失败路径', mode: 'readonly', permissions: ['project.read'] });
  await assert.rejects(() => task.invoke('example_read_note', {}), error => {
    assert.ok(error instanceof PluginHostError);
    assert.equal(error.code, 'TOOL_FAILED');
    return true;
  });
  assert.deepEqual(task.events().map(event => event.type),
    ['plan', 'tool_call', 'approval', 'tool_result', 'verification']);
  const toolResult = task.events().find(event => event.type === 'tool_result');
  assert.equal(toolResult.ok, false);
  const verification = task.events().find(event => event.type === 'verification');
  assert.equal(verification.ok, false);
  assert.equal(verification.code, 'TOOL_FAILED');
  assert.ok(!JSON.stringify(task.events()).includes('private-error-body'));
  const receipt = task.getReceipt(toolResult.receiptId);
  assert.equal(receipt.ok, false);
  assert.equal(receipt.error.code, 'SYNTHETIC_FAILURE');
  const finished = task.finish({ status: 'failed', code: 'TOOL_FAILED' });
  assert.equal(finished.status, 'failed');
  finished.events.forEach(event => validateAgentEvent(event));
});