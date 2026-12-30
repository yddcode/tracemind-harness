# Contributing

感谢你愿意完善 TraceMind UI Harness。本仓库希望保持**零运行时依赖、可静态运行、边界清晰、容易审查**。

## 开发前

1. 阅读 [README.md](README.md)、[docs/architecture.md](docs/architecture.md)、[docs/host-bridge.md](docs/host-bridge.md)、[docs/slot-contract.md](docs/slot-contract.md) 与 [BRANDING.md](BRANDING.md)。
2. 安装 Node.js 22+（不需要 `npm install`，仓库没有运行时或开发依赖）。
3. 运行基线：

```bash
npm test
npm run check
npm run demo
```

## 可以贡献什么

- 主题令牌、深浅主题一致性和可访问性改进；
- 模型选择器的键盘导航、窄屏布局、状态标签与纯数据逻辑测试；
- 输入区单行工具条、更多浮层定位、项目切换与模式控件的交互改进；
- 插件清单校验、公开事件脱敏、槽位 Worker 协议与参考示例；
- HostBridge 版本化契约、Mock 实现、错误语义与文档；
- 演示页可用性、测试覆盖与公开内容门禁规则。

## 边界

请保持以下边界：

- **UI 不直接访问真实文件、系统命令、网络或模型接口**；需要宿主能力时，通过 `HostBridge.invoke(actionId, payload)` 的已登记动作完成。
- **不在仓库内提交**真实密钥、访问令牌、内部地址、个人路径、客户资料、内部任务编号或未授权品牌素材。
- **不要引入**与项目无关的竞争产品文案、内部营销话术或仿冒官方品牌的素材；演示与测试使用合成数据。
- **不把参考宿主描述为安全沙箱**。它只用于进程内受信插件；第三方隔离、签名与更新机制属于后续独立设计。
- **许可证**：代码贡献按 MIT License 授予；品牌名称与图标使用遵守 `BRANDING.md`。提交 PR 即表示你同意这两项条款。

## 修改约定

- 保持零运行时依赖；新增测试只使用 `node:test`、`node:assert/strict` 与标准库。
- 使用 ES Modules（`.js` / `.mjs`），与现有导入方式保持一致。
- 新增交互时优先把可测试的纯逻辑放到独立模块（例如 `model-data.js`、`responsive-toolbar.js`），DOM 接线留在组件文件中。
- 变更 `tracemind.ui-bridge/v1` 或 `tracemind.plugin-manifest/v1` 形状时，必须同步更新文档、Schema（如适用）与测试；破坏性变化需要新版本号。
- 新增或修改公开文件后，运行 `npm run check`，确认没有路径、内网地址、凭据形态、内部编号、品牌素材或未解析导入问题。
- 演示页改动请用真实浏览器检查深色/浅色主题、模型选择器打开与键盘操作、窄宽工具条折叠、插件槽位 Worker 渲染与控制台无报错，并在 PR 描述里写明检查结果。

## 提交前检查清单

- [ ] `npm test` 全部通过；
- [ ] `npm run check` 零阻断问题；
- [ ] 未新增任何 `fetch(`、`XMLHttpRequest`、`WebSocket` 或真实网络请求；
- [ ] 未包含真实个人路径、内网地址、密钥或内部项目编号；
- [ ] README / docs / 示例与实现一致；
- [ ] 如改动品牌相关表述，遵守 `BRANDING.md`。

## 报告问题

请在 Issue 中提供：复现步骤、预期与实际、浏览器/操作系统版本、相关截图或控制台输出（仅使用合成数据）。安全或权限边界问题请不要公开贴出敏感材料。