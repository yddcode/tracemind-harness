import { createMockBridge } from '../src/bridge/mock-bridge.js';
import { createThemeController } from '../src/theme/theme.js';
import { createModelPicker } from '../src/components/model-picker/model-picker.js';
import { createComposerShell } from '../src/components/composer/composer-shell.js';
import { createPluginManager } from '../src/components/plugin-manager/plugin-manager.js';
import { createSlotHost } from '../src/slots/plugin-slots.js';
import { currentReasoning, selectedModelOf } from '../src/components/model-picker/model-data.js';

const byId = id => document.getElementById(id);

const bridge = createMockBridge({ delayMs: 80 });
const app = byId('app');
const main = byId('main');
const messages = byId('messages');
const chatScroll = byId('chat-scroll');
const toast = byId('demo-toast');
let toastTimer = 0;

function showToast(message) {
  if (!toast || !message) return;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

const theme = createThemeController({
  root: document.documentElement,
  toggle: byId('theme-toggle')
});

const settingsDialog = byId('settings-demo');
function openSettings() {
  if (settingsDialog && !settingsDialog.open) settingsDialog.showModal();
}
byId('settings-close')?.addEventListener('click', () => settingsDialog?.close());
settingsDialog?.addEventListener('click', event => {
  if (event.target === settingsDialog) settingsDialog.close();
});

function syncTopbar() {
  const snapshot = bridge.getSnapshot();
  const model = selectedModelOf(snapshot);
  const effort = currentReasoning(snapshot.reasoningEfforts, snapshot.reasoningEffort);
  const topbarModel = byId('topbar-model');
  if (topbarModel) {
    topbarModel.textContent = model
      ? `${model.label}${model.reasoning === false ? '' : ` · 思考${effort?.label || '默认'}`}`
      : '未选择模型';
  }
}

const modelPicker = createModelPicker({
  bridge,
  onSettings: openSettings,
  onNotice: showToast
});

function appendResult({ payload, result }) {
  const user = document.createElement('article');
  user.className = 'demo-message demo-user';
  const userBubble = document.createElement('div');
  userBubble.className = 'demo-bubble';
  userBubble.textContent = payload.text;
  user.append(userBubble);

  const assistant = document.createElement('article');
  assistant.className = 'demo-message demo-assistant';
  const assistantBubble = document.createElement('div');
  assistantBubble.className = 'demo-bubble';

  const meta = document.createElement('div');
  meta.className = 'demo-answer-meta';
  const title = document.createElement('strong');
  title.textContent = '模拟宿主 · 合成结果';
  const idBadge = document.createElement('span');
  idBadge.className = 'demo-badge';
  idBadge.textContent = result.taskId || 'demo-task';
  const statusBadge = document.createElement('span');
  statusBadge.className = 'demo-badge';
  statusBadge.textContent = result.status === 'completed' ? '已完成（合成）' : String(result.status || '未知');
  const modeBadge = document.createElement('span');
  modeBadge.className = 'demo-badge';
  modeBadge.textContent = payload.mode === 'deep' ? '深度研究（演示）' : '快速问答（演示）';
  meta.append(title, idBadge, statusBadge, modeBadge);

  const answer = document.createElement('div');
  answer.textContent = result.answer || '模拟宿主没有返回正文。';

  const steps = document.createElement('div');
  steps.className = 'demo-steps';
  for (const step of result.steps || []) {
    const row = document.createElement('div');
    row.className = 'demo-step';
    const tool = document.createElement('code');
    tool.textContent = step.tool;
    const risk = document.createElement('span');
    risk.textContent = step.risk === 'confirm' ? '确认类工具' : '只读工具';
    const state = document.createElement('span');
    state.className = 'demo-badge';
    state.textContent = step.state;
    row.append(tool, risk, state);
    steps.append(row);
  }

  assistantBubble.append(meta, answer);
  if ((result.steps || []).length) assistantBubble.append(steps);
  assistant.append(assistantBubble);
  messages.append(user, assistant);
  main.classList.add('has-messages');
  requestAnimationFrame(() => {
    chatScroll.scrollTop = chatScroll.scrollHeight;
  });
}

const composer = createComposerShell({
  bridge,
  onSubmit: appendResult,
  onNotice: showToast
});

/* Plugin slot preview dialog */
const slotDialog = byId('slot-demo');
const slotForm = byId('slot-form');
const slotGrid = byId('slot-grid');
const slotFooter = byId('slot-footer');
const slotQuery = byId('slot-query');
let slotHost = null;
let slotRendered = 0;
let slotTotal = 0;

const BLOCK_LABELS = Object.freeze({
  open: '入口已挂载',
  documents: '资料列表可见',
  empty: '空选区状态',
  progress: '任务进度',
  receipts: '回执已核验',
  pending: '等待回执',
  privacy: '隐私说明'
});

function applySlotFilter() {
  const query = slotQuery?.value.trim().toLowerCase() || '';
  for (const card of slotGrid.querySelectorAll('.slot-card')) {
    card.hidden = Boolean(query) && !card.textContent.toLowerCase().includes(query);
  }
}

function updateSlotFooter() {
  if (!slotFooter) return;
  const failed = slotGrid.querySelectorAll('.slot-card.failed').length;
  slotFooter.textContent = failed
    ? `已渲染 ${slotRendered}/${slotTotal} 个槽位，${failed} 个失败；请检查控制台。`
    : `已渲染 ${slotRendered}/${slotTotal} 个槽位 · Worker 仅收到计数，不接收原始事件。`;
}

function slotDetail(item, block, view) {
  if (item.slot === 'knowledge.panel') {
    return `合成资料：${view.documents.length ? view.documents.join('、') : '（空选区）'}`;
  }
  if (item.slot === 'message.card') {
    const states = view.receipts.map(receipt => `${receipt.tool} · ${receipt.state}`).join('；');
    return states || '暂无回执，显示等待状态。';
  }
  if (item.slot === 'task.panel') return '按脱敏事件汇总任务状态，不展示工具参数或正文。';
  if (item.slot === 'sidebar.item') return `插件 ${item.pluginId} · 入口 ${item.entry}`;
  if (item.slot === 'settings.section') return '设置页中的隐私与数据边界说明区。';
  return BLOCK_LABELS[block] || block;
}

function createSlotCard(item, block, view) {
  const card = document.createElement('section');
  card.className = 'slot-card';
  card.dataset.slot = item.slot;
  card.dataset.block = block;
  card.dataset.plugin = item.pluginId;
  const slotName = document.createElement('span');
  slotName.className = 'slot-name';
  slotName.textContent = item.slot;
  const title = document.createElement('h3');
  title.textContent = item.title;
  const blockLabel = document.createElement('div');
  blockLabel.className = 'slot-block';
  blockLabel.textContent = BLOCK_LABELS[block] || block;
  const detail = document.createElement('p');
  detail.textContent = slotDetail(item, block, view);
  card.append(slotName, title, blockLabel, detail);
  return card;
}

function runSlotPreview() {
  if (!slotDialog.open) return;
  slotHost?.revoke();
  slotHost = null;
  slotGrid.replaceChildren();
  slotRendered = 0;
  const state = bridge.getSlotState();
  slotTotal = state.manifests.length;
  if (!slotTotal) {
    slotHost = null;
    if (slotFooter) slotFooter.textContent = '没有启用的界面插件贡献；请打开“管理插件”启用界面插件。';
    return;
  }
  if (slotFooter) slotFooter.textContent = '正在请求内置布局 Worker…';
  slotHost = createSlotHost({
    manifests: state.manifests,
    allowed: state.allowed,
    render(item, block, view) {
      slotGrid.append(createSlotCard(item, block, view));
      slotRendered += 1;
      updateSlotFooter();
      applySlotFilter();
    },
    clear() {
      slotGrid.replaceChildren();
      slotRendered = 0;
    },
    failure(item) {
      const card = document.createElement('section');
      card.className = 'slot-card failed';
      card.dataset.slot = item.slot;
      card.dataset.plugin = item.pluginId;
      const slotName = document.createElement('span');
      slotName.className = 'slot-name';
      slotName.textContent = item.slot;
      const title = document.createElement('h3');
      title.textContent = item.title;
      const blockLabel = document.createElement('div');
      blockLabel.className = 'slot-block';
      blockLabel.textContent = '布局加载失败';
      card.append(slotName, title, blockLabel);
      slotGrid.append(card);
      updateSlotFooter();
    }
  });
  slotHost.show(state);
}

function openSlots() {
  if (!slotDialog || slotDialog.open) return;
  slotDialog.showModal();
  runSlotPreview();
}

byId('slot-close')?.addEventListener('click', () => slotDialog?.close());
slotDialog?.addEventListener('click', event => {
  if (event.target === slotDialog) slotDialog.close();
});
slotDialog?.addEventListener('close', () => {
  slotHost?.revoke();
  slotHost = null;
});
slotForm?.addEventListener('submit', event => {
  event.preventDefault();
  runSlotPreview();
});
byId('slot-reset')?.addEventListener('click', () => {
  slotHost?.revoke();
  slotHost = null;
  slotGrid.replaceChildren();
  slotRendered = 0;
  if (slotFooter) slotFooter.textContent = '已清空；点击“运行槽位预览”重新渲染。';
});
slotQuery?.addEventListener('input', applySlotFilter);

const pluginManager = createPluginManager({
  bridge,
  onNotice: showToast,
  onOpenSlots: openSlots
});

/* Navigation and demo shortcuts */
function resetDemoConversation() {
  messages.replaceChildren();
  main.classList.remove('has-messages');
  const input = byId('question-input');
  if (input) {
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }
  composer.setNote('演示环境 · 数据为合成内容；提交只走 Mock HostBridge，不访问网络或本机文件。');
}

byId('new-chat')?.addEventListener('click', resetDemoConversation);
byId('theme-toggle')?.addEventListener('click', syncTopbar);
byId('feature-theme')?.addEventListener('click', () => theme.toggle());
byId('nav-theme')?.addEventListener('click', () => theme.toggle());
byId('feature-model')?.addEventListener('click', () => modelPicker.open());
byId('nav-model')?.addEventListener('click', () => modelPicker.open());
byId('feature-composer')?.addEventListener('click', () => byId('question-input')?.focus());
byId('nav-workbench')?.addEventListener('click', () => byId('question-input')?.focus());
byId('feature-slots')?.addEventListener('click', openSlots);
byId('nav-slots')?.addEventListener('click', openSlots);
byId('btn-plugins')?.addEventListener('click', openSlots);
byId('nav-plugins')?.addEventListener('click', () => pluginManager.open());
byId('slot-manage')?.addEventListener('click', () => {
  slotHost?.revoke();
  slotHost = null;
  slotDialog?.close();
  pluginManager.open();
});
byId('sidebar-toggle')?.addEventListener('click', () => app.classList.toggle('sidebar-open'));

const unsubscribeTopbar = bridge.subscribeEvents(event => {
  if (event?.type === 'snapshot') syncTopbar();
});
syncTopbar();

window.addEventListener('pagehide', () => {
  unsubscribeTopbar?.();
  modelPicker.destroy();
  composer.destroy();
  theme.destroy();
  pluginManager.destroy();
  slotHost?.revoke();
  bridge.close();
});