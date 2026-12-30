export const TOOLBAR_CONTROL_IDS = Object.freeze([
  'composer-search',
  'composer-verify',
  'oa-cpp',
  'btn-external-search',
  'btn-academic-search',
  'mode-wrap',
  'research-rounds-wrap',
  'research-budget-wrap',
  'reasoning-wrap',
  'btn-model-settings'
]);

/**
 * Decide whether the toolbar needs (or must keep) its compact layout.
 * When compact is false, collapse if the live row is wider than the bar.
 * When compact is true, expand only when the measured slot layout fits with slack.
 */
export function isCompactTransition({ compact, liveNeed, compactNeed, width }) {
  return compact ? compactNeed > width - 2 : liveNeed > width + 0.5;
}