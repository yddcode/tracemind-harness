import { PluginValidationError, validateManifest } from './manifest.mjs';

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Validate a list of plugin manifests as one catalog.
 * Duplicate plugin IDs are rejected so a host never has to guess which
 * manifest owns a contribution.
 */
export function validatePluginCatalog(rawManifests) {
  if (!Array.isArray(rawManifests)) {
    throw new PluginValidationError('catalog', 'manifests 必须是数组');
  }
  const seen = new Set();
  const manifests = rawManifests.map((raw, index) => {
    let manifest;
    try {
      manifest = validateManifest(raw);
    } catch (error) {
      if (error instanceof PluginValidationError) {
        error.message = `catalog[${index}].${error.message}`;
      }
      throw error;
    }
    if (seen.has(manifest.id)) {
      throw new PluginValidationError(`catalog[${index}].id`, `重复插件 ID ${manifest.id}`);
    }
    seen.add(manifest.id);
    return manifest;
  });
  return Object.freeze(manifests);
}

/**
 * Produce the public, UI-safe summary of a validated manifest.
 * It keeps declaration metadata and contribution lists, never a handler or
 * runtime state object.
 */
export function summarizePlugin(manifest) {
  const validated = validateManifest(manifest);
  const contributes = validated.contributes;
  return deepFreeze({
    id: validated.id,
    name: validated.name,
    version: validated.version,
    kind: validated.kind,
    description: validated.description,
    permissions: [...validated.permissions],
    tools: (contributes.tools ?? []).map(tool => ({
      name: tool.name,
      description: tool.description,
      risk: tool.risk,
      permission: tool.permission
    })),
    ui: (contributes.ui ?? []).map(item => ({
      id: item.id,
      slot: item.slot,
      title: item.title,
      entry: item.entry,
      order: item.order ?? 100
    })),
    engines: (contributes.engines ?? []).map(engine => ({
      id: engine.id,
      name: engine.name,
      transport: engine.transport
    })),
    knowledgeSources: (contributes.knowledgeSources ?? []).map(source => ({
      id: source.id,
      name: source.name
    })),
    counts: {
      tools: (contributes.tools ?? []).length,
      ui: (contributes.ui ?? []).length,
      engines: (contributes.engines ?? []).length,
      knowledgeSources: (contributes.knowledgeSources ?? []).length
    }
  });
}

export function buildPluginCatalog(rawManifests) {
  return Object.freeze(validatePluginCatalog(rawManifests).map(summarizePlugin));
}