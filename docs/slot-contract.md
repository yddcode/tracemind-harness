# 插件清单与 UI 槽位契约

本文件说明 `packages/plugin-sdk/` 与 `src/slots/` 的协议、信任模型和限制。

## 插件清单（`tracemind.plugin-manifest/v1`）

清单字段与约束由 `packages/plugin-sdk/src/manifest.mjs` 与 `schema/plugin-manifest.schema.json` 定义。插件类型：

- `knowledge`：只读知识工具，只允许 `project.read` 与 `read` 风险工具；
- `tool`：普通工具，需声明权限与风险级别；
- `engine`：引擎声明；
- `ui`：UI 槽位声明，不得直接声明宿主权限。

UI 插件通过 `contributes.ui` 声明入口：

```json
{
  "id": "example-knowledge-panel",
  "slot": "knowledge.panel",
  "title": "资料空间面板",
  "entry": "./panel.js",
  "order": 50
}
```

`entry` 只能是相对路径，禁止绝对路径与 `..` 穿越；`slot` 必须是以下五类之一：

| 槽位 | 用途 | 合成示例布局块 |
|---|---|---|
| `sidebar.item` | 侧栏入口 | `open` |
| `knowledge.panel` | 资料空间面板 | `documents` / `empty` |
| `task.panel` | 任务进度与状态 | `progress` |
| `message.card` | 消息内回执卡片 | `receipts` / `pending` |
| `settings.section` | 设置页分区 | `privacy` |

## 公开事件（`tracemind.agent-event/v1`）

公开事件用于槽位读取任务进度与回执状态，必须按 `ledgerId` 与 `scopeId` 匹配，且 `seq` 从 1 连续递增。支持事件类型：

`plan`、`status`、`tool_call`、`approval`、`tool_result`、`verification`、`artifact`。

事件校验会拒绝：

- 任何包含 `args`、`arguments`、`content`、`text`、`prompt`、`messages`、`apiKey`、`token`、`secret`、`rawReceipt`、`receipt` 等字段的对象（包括嵌套对象）；
- 错误 schema 版本、非法枚举、越界序号、非法退出码或非法 SHA-256；
- 非对象或缺少必要字段的事件。

宿主私有回执只保存在宿主侧；公开事件最多包含标识符、工具名、枚举、计数、退出码与摘要。

## 回执核对

`src/slots/plugin-slots.js` 的 `readReceipts({ ledgerId, scopeId, events })` 在槽位渲染前核对事件序列：

1. `tool_call` 必须唯一，记录工具名与轮次；
2. `tool_result` 必须匹配已有调用与轮次，产生“待核验 / 已取消 / 已超时 / 执行失败”状态；
3. `verification`（`level: 'receipt'`）必须匹配同一调用与回执，更新为“回执已核验 / 核验失败”；
4. 任何重复调用、重复回执、错配轮次或顺序偏移都会抛出错误，槽位不会被渲染。

## 槽位注册与允许列表

`registry(manifests, allowed)` 要求：

- 每个 UI 清单通过 `validateManifest`；
- 插件 ID 唯一；
- 每个贡献项必须与 `allowed` 中 `{ pluginId, slot, id, entry }` 完全匹配；
- 未登记的入口直接报错。

`allowed` 由宿主提供；插件清单中的 `entry` 是绑定键，不会被直接当作脚本 URL 或 Worker URL 加载。

## 槽位宿主与 Worker 消息

`createSlotHost({ manifests, allowed, render, clear, failure, start, timeout })`：

- 每次 `show(state)` 先 `revoke()` 递增 revision，终止上一轮所有 Worker 并调用 `clear()`；
- 为每个槽位创建 Worker（默认 `new Worker(new URL('./plugin-slots.worker.js', import.meta.url), { type: 'module' })`）；
- 发送给 Worker 的消息只包含：`revision`、`slot`、`selected`（数量）、`receipts`（数量）；
- Worker 返回：`revision` 与单个布局块名称数组；
- 宿主校验 revision、消息字段、布局块是否属于该槽位允许集合，以及 `selected`/`receipts` 与数量语义是否一致；
- 超时（默认 5000ms）、Worker 错误或非法消息都会触发 `failure(item)`。

`render(item, block, view)` 只拿到脱敏视图：`{ documents: string[], receipts: [{ round, tool, state, exitCode }] }`。

## 安全限制（必须明确）

参考宿主与槽位 Worker 只用于**受信、内置或经过审核的界面扩展**，不是第三方代码安全沙箱：

- 不隔离恶意 JavaScript 的文件系统或网络访问；
- 不提供代码签名、插件商店、自动更新、权限沙箱；
- 不能把该体系描述为“可安全安装任意第三方插件”。

第三方插件隔离、签名与审核流程属于后续设计，必须在独立安全评审后实现。