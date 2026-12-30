export const PLUGIN_MANIFEST_SCHEMA = 'tracemind.plugin-manifest/v1';
export const PLUGIN_API_VERSION = 'tracemind.plugin-api/v1';
export const PLUGIN_KINDS = Object.freeze(['knowledge', 'tool', 'engine', 'ui']);

export const PLUGIN_PERMISSIONS = Object.freeze([
  'project.read',
  'project.write',
  'process.exec',
  'network',
  'model.call',
  'secrets'
]);

export const TOOL_RISKS = Object.freeze(['read', 'confirm']);

export const UI_SLOTS = Object.freeze([
  'sidebar.item',
  'knowledge.panel',
  'task.panel',
  'message.card',
  'settings.section'
]);

export const EVENT_SCHEMA = 'tracemind.agent-event/v1';
export const EVENT_TYPES = Object.freeze([
  'plan',
  'status',
  'tool_call',
  'approval',
  'tool_result',
  'verification',
  'artifact'
]);