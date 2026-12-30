export const PLUGIN_KIND_LABELS = Object.freeze({
  knowledge: '知识',
  tool: '工具',
  engine: '引擎',
  ui: '界面'
});

export const PERMISSION_LABELS = Object.freeze({
  'project.read': '读取项目',
  'project.write': '写入项目',
  'process.exec': '执行进程',
  network: '联网',
  'model.call': '调用模型',
  secrets: '读取密钥'
});

export const PLUGIN_FILTERS = Object.freeze(['all', 'knowledge', 'tool', 'engine', 'ui']);

export function pluginKindLabel(kind) {
  return PLUGIN_KIND_LABELS[kind] || String(kind);
}

export function permissionLabel(permission) {
  return PERMISSION_LABELS[permission] || String(permission);
}

export function filterPlugins(plugins, filter = 'all') {
  if (!Array.isArray(plugins)) throw new TypeError('plugins 必须是数组');
  if (!PLUGIN_FILTERS.includes(filter)) throw new Error(`未知插件筛选：${String(filter)}`);
  return filter === 'all' ? [...plugins] : plugins.filter(plugin => plugin.kind === filter);
}

export function summarizePlugins(plugins) {
  if (!Array.isArray(plugins)) throw new TypeError('plugins 必须是数组');
  const byKind = Object.fromEntries(Object.keys(PLUGIN_KIND_LABELS).map(kind => [
    kind,
    { total: 0, enabled: 0 }
  ]));
  let enabled = 0;
  for (const plugin of plugins) {
    const bucket = byKind[plugin.kind];
    if (bucket) {
      bucket.total += 1;
      if (plugin.enabled) bucket.enabled += 1;
    }
    if (plugin.enabled) enabled += 1;
  }
  return { total: plugins.length, enabled, disabled: plugins.length - enabled, byKind };
}

export function pluginContributionCounts(plugin) {
  return {
    tools: plugin.tools?.length ?? 0,
    ui: plugin.ui?.length ?? 0,
    engines: plugin.engines?.length ?? 0,
    knowledgeSources: plugin.knowledgeSources?.length ?? 0
  };
}