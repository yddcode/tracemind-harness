import { UI_SLOTS } from './constants.mjs';

export function listUiContributions(manifests, slot) {
  if (slot !== undefined && !UI_SLOTS.includes(slot)) {
    throw new Error(`未知 UI 槽位 ${String(slot)}`);
  }
  const entries = [];
  for (const manifest of manifests) {
    for (const contribution of manifest.contributes?.ui ?? []) {
      if (slot !== undefined && contribution.slot !== slot) continue;
      entries.push(Object.freeze({
        pluginId: manifest.id,
        pluginName: manifest.name,
        id: contribution.id,
        slot: contribution.slot,
        title: contribution.title,
        entry: contribution.entry,
        order: contribution.order ?? 100
      }));
    }
  }
  return entries.sort((a, b) =>
    a.order - b.order || a.pluginId.localeCompare(b.pluginId) || a.id.localeCompare(b.id));
}