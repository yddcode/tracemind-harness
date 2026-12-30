/**
 * Versioned contract between the public UI shell and a host application.
 * This module is intentionally DOM-free so it can be imported by Node tests,
 * browsers, Electron preload bridges, or a future desktop shell.
 */
export const UI_BRIDGE_VERSION = 'tracemind.ui-bridge/v1';

export const BRIDGE_ACTIONS = Object.freeze([
  'session.submit',
  'project.select',
  'model.select',
  'reasoning.select',
  'models.refresh-local',
  'settings.open',
  'plugin.set-enabled'
]);

export class BridgeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

export function assertBridge(bridge) {
  if (!bridge || typeof bridge !== 'object') throw new TypeError('bridge 必须是对象');
  for (const method of ['getSnapshot', 'subscribeEvents', 'invoke', 'getSlotState', 'close']) {
    if (typeof bridge[method] !== 'function') throw new TypeError(`bridge 缺少方法：${method}`);
  }
  const snapshot = bridge.getSnapshot();
  if (!snapshot || snapshot.version !== UI_BRIDGE_VERSION) {
    throw new TypeError(`bridge 版本必须是 ${UI_BRIDGE_VERSION}`);
  }
  if (!Array.isArray(snapshot.models) || !Array.isArray(snapshot.reasoningEfforts)) {
    throw new TypeError('bridge 快照缺少 models 或 reasoningEfforts');
  }
  if (snapshot.plugins !== undefined && !Array.isArray(snapshot.plugins)) {
    throw new TypeError('bridge 快照 plugins 必须是数组');
  }
  return bridge;
}

export function formatNoticeText(notice) {
  if (!notice || typeof notice !== 'object') return '';
  return typeof notice.message === 'string' ? notice.message.trim() : '';
}