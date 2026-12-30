export const manifest = {
  schema: 'tracemind.plugin-manifest/v1',
  apiVersion: 'tracemind.plugin-api/v1',
  id: 'example.ui.knowledge-panel',
  name: '资料空间面板示例',
  version: '0.1.0',
  kind: 'ui',
  description: '声明一个挂载到 knowledge.panel 的 UI 槽位条目；第一阶段只做清单和槽位校验。',
  permissions: [],
  contributes: {
    ui: [
      {
        id: 'example-knowledge-panel',
        slot: 'knowledge.panel',
        title: '资料空间',
        entry: './panel.js',
        order: 50
      }
    ]
  }
};

export function createKnowledgePanelUiPlugin() {
  return { manifest: structuredClone(manifest), tools: {} };
}

export default createKnowledgePanelUiPlugin;