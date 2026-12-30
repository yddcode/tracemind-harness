# TraceMind UI Harness

可独立运行的界面壳与插件契约仓库：**主题系统、双栏模型选择器、单行输入区工具条、插件管理与权限目录、五类 UI 插件槽位、插件 SDK、HostBridge 契约和离线合成演示**。

本仓库采用 **MIT License**（见 [LICENSE](LICENSE)）。品牌名称与图标不随代码许可授权，商业化使用边界见 [BRANDING.md](BRANDING.md)。

> 这是一个界面与协议层项目：不包含真实检索、模型调用、文件读写、工具执行、审批、账本、计费或桌面打包实现。演示页面只使用合成数据与 Mock HostBridge，不会访问网络或本机文件。

## 相关链接

- **问迹桌面端发布与反馈仓库**：<https://github.com/yddcode/trace-mind-release>
- **安装包与更新日志**：<https://github.com/yddcode/trace-mind-release/releases>
- **官网与用户指南**：<https://trace-mind.com/> · <https://trace-mind.com/docs.html>
- **品牌使用边界**：[BRANDING.md](BRANDING.md)（「问迹 / TraceMind」名称、图标与品牌视觉不随 MIT 代码许可授权）

## 包含什么

| 目录 / 文件 | 内容 |
|---|---|
| `src/theme/` | 深色主题、浅色主题、语义令牌与主题控制器（`style.css`、`theme-light.css`、`appearance.css`、`theme.js`） |
| `src/components/model-picker/` | 双栏模型选择器：左侧详情卡（说明、消耗速度、可用状态、思考强度、上下文窗口），右侧分组模型列表；支持键盘导航、离线/需确认标签、窄屏降级与浅色主题；纯逻辑位于 `model-data.js` |
| `src/components/composer/` | 输入区壳：单行自适应工具条、空间不足时的“更多”浮层、项目切换、模式开关、发送按钮与可扩展的 `responsive-toolbar.js` |
| `src/components/plugin-manager/` | 插件目录与权限面板：按知识/工具/引擎/界面筛选、权限标签、贡献清单、启停开关与插件注册表状态同步 |
| `src/plugins/` | 宿主侧受信插件注册表：校验目录、维护启停状态，并按启用状态过滤 UI 槽位注册 |
| `src/slots/` | 五类 UI 槽位宿主：清单注册、回执核对、Worker 布局预览与最小示例样式 |
| `packages/plugin-sdk/` | 零运行时依赖的插件 SDK：清单校验、目录摘要、权限、公开事件、参考宿主、四类示例插件与 JSON Schema |
| `src/bridge/` | 版本化 HostBridge 契约 `tracemind.ui-bridge/v1` 与合成 Mock 实现 |
| `demo/` | 无需后端的静态演示页：主题切换、模型选择器、输入区壳、合成任务提交、插件管理与插件槽位预览 |
| `tests/` | Node 内置测试：纯逻辑、契约、槽位 Worker 模拟、公开内容扫描与静态约束 |
| `scripts/` | 零依赖静态服务器（`serve.mjs`）与公开内容门禁（`check-content.mjs`） |
| `docs/` | [架构](docs/architecture.md)、[HostBridge 契约](docs/host-bridge.md)、[槽位契约](docs/slot-contract.md)、[发布检查](docs/publishing.md) |

## 快速开始

要求 Node.js 22 或更高版本，无需安装任何依赖。

```bash
npm test
npm run check
npm run demo
```

打开 <http://127.0.0.1:4173/demo/> 即可查看演示。演示包含：

1. **主题**：右上角按钮或侧栏“切换主题”在深色/浅色之间切换，并写入 `localStorage`。
2. **模型选择器**：点击输入区右侧模型按钮打开双栏面板；悬停/方向键切换详情卡，点击“思考强度”循环切换档位，点击“重新检测本机模型”经 HostBridge 触发 mock 动作。
3. **输入区壳**：缩窄窗口时工具条始终保持单行，次要控件自动收进“更多”浮层；支持项目切换、模式选择、联网/查证/编程开关与合成提交。
4. **插件管理**：点击侧栏“插件管理”，查看 8 个合成插件（知识、工具、引擎各 1 个，界面 5 个）的权限标签、工具风险与贡献清单；支持按类型筛选和逐项启停。停用界面插件后，槽位预览会立即过滤其贡献。
5. **插件槽位**：点击顶栏“插件槽位”或弹窗内“槽位预览”，查看五类槽位的 Worker 布局结果与回执核对状态；全部界面插件停用时会显示明确的空状态。

## 最小接入方式

```js
import { createMockBridge } from './src/bridge/mock-bridge.js';
import { createModelPicker } from './src/components/model-picker/model-picker.js';
import { createComposerShell } from './src/components/composer/composer-shell.js';
import { createThemeController } from './src/theme/theme.js';

const bridge = createMockBridge(); // 真实宿主中替换为私有适配器
const theme = createThemeController({ toggle: document.getElementById('theme-toggle') });
const picker = createModelPicker({ bridge, onSettings: openSettings });
const composer = createComposerShell({ bridge, onSubmit: showResult });
```

真实宿主需要实现 `src/bridge/host-bridge.js` 定义的 `tracemind.ui-bridge/v1` 接口，并负责权限判断、任务范围、模型调用、文件访问、外发确认与回执。公开 UI 不直接访问本机资源。

## 插件与槽位

- 插件 SDK 测试：`node --test packages/plugin-sdk/test/plugin-sdk.test.mjs`
- 插件目录校验与摘要：`packages/plugin-sdk/src/catalog.mjs` 导出 `validatePluginCatalog`、`summarizePlugin`、`buildPluginCatalog`
- 宿主启停状态：`src/plugins/plugin-registry.js` 的 `createPluginRegistry({ manifests, disabled })` 只维护启停状态与槽位允许列表，不加载或执行插件代码
- 插件管理组件：`createPluginManager({ bridge, onNotice, onOpenSlots })` 通过 HostBridge 的 `plugin.set-enabled` 动作启停插件，并监听 `snapshot` 事件刷新
- 槽位清单：`sidebar.item`、`knowledge.panel`、`task.panel`、`message.card`、`settings.section`
- 参考宿主只执行进程内受信插件，**不是安全沙箱**。第三方插件隔离、签名和更新机制尚未实现；详见 [docs/slot-contract.md](docs/slot-contract.md)。

## 公开内容门禁

```bash
npm run check
```

`scripts/check-content.mjs` 会检查：必需文件、MIT 许可、品牌政策关键词、绝对路径、内网地址、凭据形态、内部任务编号、竞争产品名称、网络 API 使用提示，以及 `src/` 下相对导入是否可解析。所有提交应在 `npm test` 与 `npm run check` 通过后再推送。

## 贡献

欢迎完善主题细节、模型选择器交互、输入区工具条的可访问性、插件槽位与 HostBridge 契约。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [BRANDING.md](BRANDING.md)。

## 许可与品牌

- **代码**：MIT License，可自由使用、修改、分发与商用，需保留版权与许可声明。
- **品牌名称与图标**：“问迹 / TraceMind”及官方图标、标识与品牌视觉不包含在 MIT 许可内；商业分发、SaaS 或商业宣传中的使用需要事先书面授权。详见 [BRANDING.md](BRANDING.md)。
- **第三方依赖**：当前零运行时依赖；说明见 [NOTICE](NOTICE)。