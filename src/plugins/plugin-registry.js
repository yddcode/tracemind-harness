import {
  summarizePlugin,
  validatePluginCatalog
} from '../../packages/plugin-sdk/src/catalog.mjs';

export class PluginStateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PluginStateError';
    this.code = code;
  }
}

/**
 * Host-side enablement registry for trusted catalog entries.
 * It never loads plugin code: it only tracks which validated manifests are
 * active and exposes the UI slot registrations that are currently enabled.
 */
export function createPluginRegistry({ manifests, disabled = [] } = {}) {
  if (!Array.isArray(disabled)) throw new TypeError('disabled 必须是插件 ID 数组');
  const catalog = validatePluginCatalog(manifests);
  const summaries = Object.freeze(catalog.map(summarizePlugin));
  const known = new Set(catalog.map(manifest => manifest.id));
  for (const id of disabled) {
    if (typeof id !== 'string' || !known.has(id)) {
      throw new PluginStateError('UNKNOWN_PLUGIN', `未知插件：${String(id)}`);
    }
  }
  const disabledSet = new Set(disabled);
  const enabledSet = new Set(catalog.map(manifest => manifest.id).filter(id => !disabledSet.has(id)));

  function requireKnown(pluginId) {
    if (typeof pluginId !== 'string' || !known.has(pluginId)) {
      throw new PluginStateError('UNKNOWN_PLUGIN', `未知插件：${String(pluginId)}`);
    }
  }

  function entryOf(pluginId) {
    const summary = summaries.find(item => item.id === pluginId);
    return Object.freeze({ ...summary, enabled: enabledSet.has(pluginId) });
  }

  return Object.freeze({
    list() {
      return Object.freeze(summaries.map(item => Object.freeze({ ...item, enabled: enabledSet.has(item.id) })));
    },

    get(pluginId) {
      requireKnown(pluginId);
      return entryOf(pluginId);
    },

    isEnabled(pluginId) {
      requireKnown(pluginId);
      return enabledSet.has(pluginId);
    },

    setEnabled(pluginId, enabled) {
      requireKnown(pluginId);
      if (typeof enabled !== 'boolean') {
        throw new PluginStateError('INVALID_PLUGIN_STATE', 'enabled 必须是布尔值');
      }
      if (enabled) enabledSet.add(pluginId);
      else enabledSet.delete(pluginId);
      return Object.freeze({ pluginId, enabled });
    },

    enabledManifests() {
      return Object.freeze(catalog.filter(manifest => enabledSet.has(manifest.id)));
    },

    slotRegistration() {
      const ui = catalog.filter(manifest => enabledSet.has(manifest.id) && manifest.kind === 'ui');
      const allowed = ui.flatMap(manifest => manifest.contributes.ui.map(item => Object.freeze({
        pluginId: manifest.id,
        slot: item.slot,
        id: item.id,
        entry: item.entry
      })));
      return Object.freeze({
        manifests: Object.freeze(ui),
        allowed: Object.freeze(allowed)
      });
    }
  });
}