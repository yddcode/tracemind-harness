# 架构说明

## 目标

TraceMind UI Harness 把本地知识工作助手的**界面表现层**与**可信执行层**分开：

```text
公开 UI 壳（本仓库）
  theme / model-picker / composer-shell / slots / plugin-sdk
            │
            ▼
HostBridge（tracemind.ui-bridge/v1，本仓库定义契约与 mock）
            │
            ▼
私有宿主适配器（由集成方实现）
  模型路由、检索、证据、授权审批、任务账本、回执、计费、密钥
            │
            ▼
私有核心与运行时
```

## 分层与职责

| 层 | 仓库路径 | 负责 | 不负责 |
|---|---|---|---|
| 主题 | `src/theme/` | 设计令牌、深浅主题覆盖、主题状态持久化 | 业务状态、数据请求 |
| 通用组件 | `src/components/` | 模型选择器、输入区工具条、纯展示逻辑、键盘交互 | 直接调用后端、批准权限、保存模型密钥 |
| 槽位宿主 | `src/slots/`、`packages/plugin-sdk/` | 插件清单校验、事件脱敏校验、槽位注册、Worker 布局 | 运行第三方任意脚本、执行真实工具 |
| 桥接层 | `src/bridge/` | 版本化接口定义、合成 Mock 宿主、错误语义 | 真实文件/网络/模型访问 |
| 演示 | `demo/` | 用合成数据验证组件与样式 | 生产宿主能力 |

## 组件数据流

### 主题

`theme.js` 读取 `localStorage` 与系统偏好，设置 `document.documentElement.dataset.theme`。所有颜色通过 `appearance.css` 与主题覆盖文件中的 CSS 变量表达；组件样式不写死品牌色。演示页的 `#theme-toggle` 在深色/浅色间切换，并同步按钮图标与无障碍标签。

### 模型选择器

1. `createModelPicker({ bridge, onSettings, onNotice })` 从 `bridge.getSnapshot()` 获取模型列表、当前模型、思考档位。
2. `model-data.js` 提供可测试纯逻辑：分组、标签、倍率格式化、上下文格式化、状态映射、思考档位轮换。
3. 组件渲染两栏：左侧详情卡、右侧分组列表，同时同步隐藏的 `<select id="model-select">` 作为状态源，并在选择成功后派发 `change` 事件，便于宿主或表单集成。
4. 切换模型、切换思考档位、重新检测本机模型都通过 `bridge.invoke(actionId, payload)` 完成；界面不猜测成功，失败时回滚选择并提示错误。
5. 思考控件在输入区保持隐藏，状态通过隐藏的 `<select id="reasoning-select">` 与详情卡里的“思考强度”行维护。

### 输入区壳

1. `createComposerShell({ bridge, onSubmit, onNotice })` 绑定输入框、工具条、项目选择器、模式开关和发送按钮。
2. `responsive-toolbar.js` 提供纯函数 `isCompactTransition`，组件内用 `ResizeObserver` 与 `MutationObserver` 测量行宽；当单行放不下时，把次要控件移动到 `#composer-options` 浮层，保留原 DOM 节点、事件与状态，窗口变宽后按注释锚点还原。
3. 提交时组装 `{ text, modelId, reasoningEffort, mode, toggles, projectId, research }`，经 `invoke('session.submit', payload)` 交给宿主；演示中的 Mock 只返回合成结果。
4. 输入法组合输入期间的 Enter 不触发提交；Shift+Enter 换行；空白输入不提交。

### 插件槽位与插件管理

`plugin-slots.js` 接受清单与允许列表，校验每个 UI 入口都已登记；`show({ scopeId, ledgerId, events, selected })` 先用 SDK 校验公开事件并核对回执，再为每个槽位启动同源 Worker。Worker 只接收计数，返回内置布局块名称；渲染回调只拿到脱敏的文档名称与回执状态。详见 [slot-contract.md](slot-contract.md)。

插件目录与启停流：

1. SDK 的 `catalog.mjs` 用 `validatePluginCatalog()` 校验整组清单并拒绝重复插件 ID，`summarizePlugin()` 只输出公开声明元数据，不暴露运行时 handler。
2. 宿主侧 `src/plugins/plugin-registry.js` 创建只读目录项与启停集合；`slotRegistration()` 只返回已启用且 `kind: 'ui'` 的清单和允许列表。
3. `createPluginManager()` 读取 `snapshot.plugins` 展示权限与贡献，通过 `invoke('plugin.set-enabled', { pluginId, enabled })` 切换状态；Mock 宿主会过滤 `getSlotState()`，使停用的界面插件立即从槽位预览移除。
4. 演示页的 8 个合成插件覆盖知识、工具、引擎、界面四类，其中工具示例同时展示只读工具与需确认工具；这些仍是声明与合成数据，不安装或执行第三方代码。

## 为什么把 UI 独立出来

- 社区可以只改界面、主题和插件协议，不需要接触私有核心；
- 界面可以在没有后端的情况下独立运行、截图和做交互测试；
- 真实宿主实现桥接契约即可替换 Mock，不需要重写组件；
- 公开内容扫描、MIT 许可与品牌边界都能在独立仓库中明确执行。

## 非目标

- 不提供任意 shell、任意文件系统访问或自动批准工具调用；
- 不提供第三方插件沙箱、签名或市场安装机制；
- 不包含 Electron/Tauri 打包配置、桌面更新器或原生模块；
- 不在演示中调用任何真实模型、网络接口或本地服务。