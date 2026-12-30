# HostBridge 契约（`tracemind.ui-bridge/v1`）

`src/bridge/host-bridge.js` 定义了公开 UI 与宿主应用之间的最小接口。真实宿主适配器应由集成方实现并留在私有仓库；本仓库提供 `src/bridge/mock-bridge.js` 作为离线合成实现。

## 接口

实现对象必须包含以下方法，并通过 `assertBridge(bridge)` 检查：

```js
{
  getSnapshot(): Snapshot,
  subscribeEvents(listener): () => void,
  invoke(actionId, payload): Promise<Result>,
  getSlotState(): SlotState,
  close(): void
}
```

### `getSnapshot()`

返回当前公开的只读界面快照。必须是冻结或不可变数据，包含：

```js
{
  version: 'tracemind.ui-bridge/v1',
  project: { id, name, sourceCount, selectedCount },
  projects: [{ id, name, sourceCount }],
  models: [{
    id, label, provider, group, description, caption,
    rate,            // 0 表示免费；正数表示倍率；null 表示未标注
    contextLength,   // 正整数 token 数；未知时为 null
    online,          // false 表示不可选择
    needsReview,     // 表示需要逐次确认策略
    reasoning,       // false 表示不支持思考档位
    promo            // 可选展示标签
  }],
  selectedModel: 'model-id',
  reasoningEfforts: [{ id, label }],
  reasoningEffort: 'effort-id',
  capabilities: { search, verify, code, web, academic },
  plugins: [/* 可选；由 validatePluginCatalog + summarizePlugin 生成的公开插件摘要，含 enabled 布尔值 */]
}
```

`provider` 使用通用枚举：`auto`、`builtin`、`local`、`gateway`、`local-engine`、`cloud`。界面根据它选择图标与标签文案，不绑定任何具体模型或服务商。

### `subscribeEvents(listener)`

订阅宿主推送的脱敏事件，返回取消订阅函数。当前公开 UI 识别：

- `{ type: 'snapshot', reason }`：快照发生变化，组件重新读取 `getSnapshot()`；
- `{ type: 'notice', level, message }`：宿主提示信息，界面显示在提示区；
- `{ type: 'task.finished', taskId, status }`：合成任务完成提示。

涉及工具调用与回执的正式事件使用 `tracemind.agent-event/v1`，通过 `getSlotState()` 提供给槽位宿主；`subscribeEvents` 不得传递原始参数、文档正文、凭据或私密回执。

### `invoke(actionId, payload)`

只允许调用 `BRIDGE_ACTIONS` 中登记的动作；未知动作必须抛出带 `code` 的 `BridgeError`：

| 动作 | 负载 | 返回 | 说明 |
|---|---|---|---|
| `model.select` | `{ modelId }` | `{ selectedModel }` | 未知模型或未连接模型必须拒绝 |
| `reasoning.select` | `{ effortId }` | `{ reasoningEffort }` | 未知档位必须拒绝 |
| `project.select` | `{ projectId }` | `{ projectId }` | 未知项目必须拒绝 |
| `models.refresh-local` | `{}` | `{ found }` | 触发宿主本机模型检测；界面只展示结果 |
| `settings.open` | `{}` | `{ opened }` | 请求宿主打开设置；演示页由 UI 打开说明弹窗 |
| `plugin.set-enabled` | `{ pluginId, enabled }` | `{ pluginId, enabled }` | 启停目录中的受信插件；未知 ID 返回 `UNKNOWN_PLUGIN`，非布尔状态返回 `INVALID_PLUGIN_STATE`；只改变注册状态，不加载或执行插件代码 |
| `session.submit` | `{ text, modelId, reasoningEffort, mode, toggles, projectId, research }` | `{ taskId, status, synthetic? , answer?, steps? }` | 提交任务给宿主；权限、外发确认、真实执行全部在宿主内完成 |

错误约定：抛出 `BridgeError(code, message)`，`code` 使用稳定大写下划线枚举，例如 `UNKNOWN_MODEL`、`MODEL_OFFLINE`、`EMPTY_PROMPT`、`UNSUPPORTED_ACTION`、`BRIDGE_CLOSED`。

> 真实宿主可以扩展动作，但必须先在契约中登记并同步文档与测试；界面不得依赖未登记动作或猜测越权调用会成功。

### `getSlotState()`

返回槽位宿主需要的脱敏状态：

```js
{
  manifests: [/* tracemind.plugin-manifest/v1 */],
  allowed: [{ pluginId, slot, id, entry }],
  scopeId, ledgerId,
  selected: ['展示名称 1', '展示名称 2'],
  events: [/* tracemind.agent-event/v1，序号从 1 连续 */]
}
```

`selected` 只能包含展示名称，不能包含路径分隔符；`events` 必须通过 SDK 校验，且不能携带原始参数、正文或私密回执。

### `close()`

关闭桥接，释放订阅与资源；关闭后所有方法应明确失败（例如 `BRIDGE_CLOSED`），不得静默返回成功。

## Mock 实现

`createMockBridge({ delayMs })` 提供：

- 2 个合成项目、4 个合成模型（1 个未连接、1 个需确认、1 个免费本机模型、1 个免费规则模型）；
- 3 个思考档位（快速/标准/深度）；
- 合成任务提交结果，带两条“回执已核验”的演示步骤；
- 8 个合成插件目录项（知识、工具、引擎各 1 个，界面插件 5 个），对应 5 类完整槽位状态；停用界面插件后槽位清单与允许列表同步过滤；
- `plugin.set-enabled` 动作与 `snapshot`（`reason: 'plugins'`）事件；
- 可配置的异步延迟，用于检查按钮禁用、错误回滚与加载提示。

Mock 不读取磁盘、不发起网络请求、不调用模型。

## 版本演进

- `tracemind.ui-bridge/v1` 内的向后兼容新增（可选字段、可选动作）可以保持版本号并更新文档与测试；
- 删除字段、改变字段含义、改变权限语义时必须升级版本号；
- 主仓库或其他宿主适配器应通过 `assertBridge` 与契约测试验证兼容性。