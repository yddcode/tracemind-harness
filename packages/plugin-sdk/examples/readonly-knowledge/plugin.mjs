const FIXTURE_SOURCES = Object.freeze([
  {
    sourceId: 'sample-manual',
    relativePath: 'manual/install.md',
    version: 'v1',
    title: '示例安装手册',
    locator: 'L12'
  },
  {
    sourceId: 'sample-release',
    relativePath: 'release/notes.md',
    version: 'v2',
    title: '示例版本说明',
    locator: 'L3'
  }
]);

export const manifest = {
  schema: 'tracemind.plugin-manifest/v1',
  apiVersion: 'tracemind.plugin-api/v1',
  id: 'example.knowledge.readonly',
  name: '只读资料示例插件',
  version: '0.1.0',
  kind: 'knowledge',
  description: '演示知识插件如何声明只读工具、project.read 权限和知识源元数据。',
  permissions: ['project.read'],
  contributes: {
    tools: [
      {
        name: 'example_search_sources',
        description: '在任务授权范围内搜索合成示例资料元数据，不访问磁盘或网络。',
        risk: 'read',
        permission: 'project.read',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', maxLength: 120 }
          },
          additionalProperties: false
        }
      }
    ],
    knowledgeSources: [
      { id: 'sample_docs', name: '合成示例手册' }
    ]
  }
};

export function createReadonlyKnowledgePlugin() {
  return {
    manifest: structuredClone(manifest),
    tools: {
      async example_search_sources(args, context) {
        const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
        const scoped = Array.isArray(context.scope?.sources) ? context.scope.sources : FIXTURE_SOURCES;
        const matches = scoped
          .filter(source => typeof source?.relativePath === 'string' && typeof source?.sourceId === 'string')
          .filter(source => !query ||
            String(source.title ?? '').toLowerCase().includes(query) ||
            source.relativePath.toLowerCase().includes(query))
          .slice(0, 10)
          .map(source => ({
            sourceId: source.sourceId,
            relativePath: source.relativePath,
            version: String(source.version ?? 'v1'),
            title: String(source.title ?? source.relativePath),
            locator: String(source.locator ?? 'L1')
          }));
        return { scopeId: context.scopeId, matches };
      }
    }
  };
}

export default createReadonlyKnowledgePlugin;