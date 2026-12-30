export const manifest = {
  schema: 'tracemind.plugin-manifest/v1',
  apiVersion: 'tracemind.plugin-api/v1',
  id: 'example.engine.local',
  name: '示例本机引擎描述',
  version: '0.1.0',
  kind: 'engine',
  description: '仅演示引擎插件的清单结构；第一阶段不在参考宿主中启动引擎。',
  permissions: ['model.call'],
  contributes: {
    engines: [
      { id: 'example_local_engine', name: '示例本机引擎', transport: 'local' }
    ]
  }
};

export function createLocalEngineDescriptorPlugin() {
  return { manifest: structuredClone(manifest), tools: {} };
}

export default createLocalEngineDescriptorPlugin;