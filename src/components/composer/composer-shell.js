import {
  TOOLBAR_CONTROL_IDS,
  isCompactTransition
} from './responsive-toolbar.js';
import { formatRate, selectedModelOf } from '../model-picker/model-data.js';

const byId = id => document.getElementById(id);

export function createComposerShell({
  bridge,
  onSubmit = null,
  onNotice = null
} = {}) {
  if (!bridge || typeof bridge.getSnapshot !== 'function' || typeof bridge.invoke !== 'function') {
    throw new TypeError('createComposerShell 需要 HostBridge');
  }
  const els = {
    composer: byId('composer'),
    input: byId('question-input'),
    send: byId('btn-send'),
    more: byId('composer-more'),
    options: byId('composer-options'),
    note: byId('composer-note'),
    cost: byId('cost-hint'),
    sourceHint: byId('source-filter-hint'),
    projectPicker: byId('project-picker'),
    projectButton: byId('btn-select-folder'),
    projectLabel: byId('folder-btn-label'),
    projectPopover: byId('project-popover'),
    projectList: byId('project-popover-list'),
    projectSub: byId('project-popover-sub'),
    projectAdd: byId('btn-project-add'),
    addFolder: byId('btn-add-folder'),
    search: byId('composer-search'),
    verify: byId('composer-verify'),
    code: byId('oa-cpp'),
    web: byId('btn-external-search'),
    academic: byId('btn-academic-search'),
    mode: byId('mode-select'),
    roundsWrap: byId('research-rounds-wrap'),
    rounds: byId('research-rounds-select'),
    budgetWrap: byId('research-budget-wrap'),
    budget: byId('research-budget-select')
  };
  if (!els.composer || !els.input || !els.send) {
    throw new Error('输入区壳缺少必要 DOM：composer / question-input / btn-send');
  }
  const bar = els.composer.querySelector('.composer-bar');
  const left = bar?.querySelector('.composer-left');
  const right = bar?.querySelector('.composer-right');

  let snapshot = bridge.getSnapshot();
  let busy = false;
  let composing = false;
  let projectOpen = false;
  let frame = 0;
  let compact = false;
  let responsiveController = null;

  function notify(message) {
    const text = String(message || '').trim();
    if (!text) return;
    if (els.note) els.note.textContent = text;
    if (typeof onNotice === 'function') onNotice(text);
  }

  function toggleState(button) {
    return button?.getAttribute('aria-pressed') === 'true';
  }

  function setToggle(button, value) {
    if (!button) return;
    button.setAttribute('aria-pressed', String(Boolean(value)));
  }

  function capabilityOf(button, capability) {
    if (!button) return;
    const available = snapshot.capabilities?.[capability] !== false;
    button.disabled = !available || busy;
    if (!available) setToggle(button, false);
  }

  function collectToggles() {
    return {
      search: snapshot.capabilities?.search !== false,
      verify: toggleState(els.verify),
      code: toggleState(els.code),
      web: toggleState(els.web),
      academic: toggleState(els.academic)
    };
  }

  function autoGrow() {
    if (!els.input) return;
    els.input.style.height = 'auto';
    els.input.style.height = `${Math.min(els.input.scrollHeight || 24, 180)}px`;
  }

  function updateSendState() {
    if (!els.send) return;
    const hasText = Boolean(els.input.value.trim());
    els.send.disabled = busy || !hasText;
  }

  function updateCostHint() {
    if (!els.cost) return;
    const model = selectedModelOf(snapshot);
    if (!model) {
      els.cost.textContent = '';
      return;
    }
    const rate = formatRate(model.rate);
    const active = Object.entries(collectToggles())
      .filter(([key, value]) => key !== 'search' && value)
      .map(([key]) => ({ verify: '查证', code: '编程', web: '联网', academic: '学术' }[key]))
      .join('、');
    els.cost.textContent = `合成演示 · ${model.label}（${rate}）${active ? ` · 启用：${active}` : ''} · 不产生费用`;
  }

  function renderProjects() {
    if (!els.projectList) return;
    const projects = snapshot.projects || [];
    els.projectList.replaceChildren(...projects.map(project => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `project-popover-item${project.id === snapshot.project.id ? ' active' : ''}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(project.id === snapshot.project.id));
      const name = document.createElement('span');
      name.className = 'pp-name';
      name.textContent = project.name;
      const meta = document.createElement('span');
      meta.className = 'pp-meta';
      meta.textContent = `${project.sourceCount} 份`;
      item.append(name, meta);
      item.addEventListener('click', async () => {
        if (busy) return;
        try {
          await bridge.invoke('project.select', { projectId: project.id });
          snapshot = bridge.getSnapshot();
          renderProjects();
          syncSnapshot();
          closeProjectPopover();
        } catch (error) {
          notify(error?.message || '切换项目失败');
        }
      });
      return item;
    }));
    if (els.projectSub) els.projectSub.textContent = `${projects.length} 个合成项目`;
    if (els.projectLabel) els.projectLabel.textContent = snapshot.project.name;
    if (els.sourceHint) {
      els.sourceHint.textContent = `本轮范围：${snapshot.project.name} · ${snapshot.project.selectedCount} 份合成资料`;
    }
  }

  function syncSnapshot() {
    snapshot = bridge.getSnapshot();
    const caps = snapshot.capabilities || {};
    if (els.search) els.search.disabled = caps.search === false || busy;
    capabilityOf(els.verify, 'verify');
    capabilityOf(els.code, 'code');
    capabilityOf(els.web, 'web');
    capabilityOf(els.academic, 'academic');
    if (els.projectButton) els.projectButton.disabled = busy;
    if (els.addFolder) els.addFolder.disabled = busy;
    renderProjects();
    updateCostHint();
    updateSendState();
  }

  function openProjectPopover() {
    if (!els.projectPopover || projectOpen) return;
    projectOpen = true;
    els.projectPopover.hidden = false;
    els.projectPopover.style.display = '';
    els.projectButton?.setAttribute('aria-expanded', 'true');
  }

  function closeProjectPopover() {
    if (!els.projectPopover || !projectOpen) return;
    projectOpen = false;
    els.projectPopover.hidden = true;
    els.projectPopover.style.display = 'none';
    els.projectButton?.setAttribute('aria-expanded', 'false');
  }

  function toggleProjectPopover() {
    if (projectOpen) closeProjectPopover();
    else openProjectPopover();
  }

  function onDocumentPointerDown(event) {
    if (!projectOpen) return;
    if (els.projectPicker?.contains(event.target) || els.addFolder?.contains(event.target)) return;
    closeProjectPopover();
  }

  function refreshResearchVisibility() {
    const deep = els.mode?.value === 'deep';
    for (const wrap of [els.roundsWrap, els.budgetWrap]) {
      if (!wrap) continue;
      wrap.hidden = !deep;
      wrap.style.display = deep ? '' : 'none';
    }
  }

  function onModeChange() {
    refreshResearchVisibility();
    updateCostHint();
  }

  function onToggleButton(button) {
    if (!button || button.disabled) return;
    setToggle(button, !toggleState(button));
    updateCostHint();
  }

  async function submit() {
    if (busy) return;
    const text = els.input.value.trim();
    if (!text) return;
    busy = true;
    els.input.setAttribute('aria-busy', 'true');
    syncSnapshot();
    notify('正在由模拟宿主处理…');
    const payload = {
      text,
      modelId: snapshot.selectedModel,
      reasoningEffort: snapshot.reasoningEffort,
      mode: els.mode?.value || 'quick',
      toggles: collectToggles(),
      projectId: snapshot.project.id,
      research: els.mode?.value === 'deep'
        ? { rounds: Number(els.rounds?.value || 3), budget: Number(els.budget?.value || 0) }
        : null
    };
    try {
      const result = await bridge.invoke('session.submit', payload);
      if (typeof onSubmit === 'function') onSubmit({ payload, result });
      notify(`合成任务 ${result?.taskId || ''} 已结束（${result?.status || 'completed'}）；未访问真实文件或网络。`);
      els.input.value = '';
      autoGrow();
    } catch (error) {
      notify(error?.message || '提交失败');
    } finally {
      busy = false;
      els.input.removeAttribute('aria-busy');
      syncSnapshot();
    }
  }

  function positionOptions() {
    if (!els.more || !els.options) return;
    const box = els.more.getBoundingClientRect();
    if (els.options.matches(':popover-open')) {
      els.options.style.left = `${Math.max(8, Math.min(innerWidth - els.options.offsetWidth - 8, box.left))}px`;
      els.options.style.top = `${Math.max(8, box.top - els.options.offsetHeight - 8)}px`;
    }
  }

  function initResponsiveToolbar() {
    if (!bar || !left || !right || !els.more || !els.options) return () => {};
    const controls = TOOLBAR_CONTROL_IDS
      .map(id => {
        const node = byId(id);
        if (!node) return null;
        const anchor = document.createComment(id);
        node.before(anchor);
        return { node, anchor };
      })
      .filter(Boolean);
    const widths = new Map();
    const gapOf = node => parseFloat(getComputedStyle(node).columnGap)
      || parseFloat(getComputedStyle(node).gap)
      || 0;
    const shown = node => !node.hidden && node.style.display !== 'none';
    const rowWidth = (node, controlsAsSlots = false) => {
      let total = 0;
      let count = 0;
      for (const child of node.children) {
        if (child === els.options || (controlsAsSlots && child === els.more)) continue;
        if (!child.getClientRects().length) continue;
        total += child.getBoundingClientRect().width;
        count += 1;
      }
      if (controlsAsSlots) {
        for (const { node: control, anchor } of controls) {
          if (anchor.parentNode !== node || !shown(control)) continue;
          total += widths.get(control) || 0;
          count += 1;
        }
      }
      return total + gapOf(node) * Math.max(0, count - 1);
    };
    const measureControls = () => {
      for (const { node } of controls) {
        if (!node.getClientRects().length || !shown(node)) continue;
        const width = node.getBoundingClientRect().width;
        if (width > 0) widths.set(node, width);
      }
    };
    const liveNeed = () => rowWidth(left) + rowWidth(right) + gapOf(bar);
    const compactNeed = () => rowWidth(left, true) + rowWidth(right, true) + gapOf(bar);
    const setCompact = next => {
      if (next === compact) return;
      if (els.options.matches(':popover-open')) els.options.hidePopover();
      if (next) {
        measureControls();
        for (const { node } of controls) els.options.append(node);
      } else {
        for (const { node, anchor } of controls) anchor.after(node);
        measureControls();
      }
      compact = next;
      els.more.hidden = !compact;
    };
    const resize = () => {
      if (!compact) measureControls();
      const width = bar.clientWidth;
      if (!compact) {
        if (isCompactTransition({ compact, liveNeed: liveNeed(), compactNeed: compactNeed(), width })) {
          setCompact(true);
        }
      } else if (!isCompactTransition({ compact, liveNeed: liveNeed(), compactNeed: compactNeed(), width })) {
        setCompact(false);
        if (isCompactTransition({ compact, liveNeed: liveNeed(), compactNeed: compactNeed(), width: bar.clientWidth })) {
          setCompact(true);
        }
      }
      positionOptions();
    };
    const scheduleResize = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        resize();
      });
    };
    const observer = new ResizeObserver(scheduleResize);
    observer.observe(bar);
    observer.observe(els.composer);
    const mutator = new MutationObserver(() => scheduleResize());
    mutator.observe(bar, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'hidden', 'class']
    });
    els.options.addEventListener('toggle', positionOptions);
    window.addEventListener('resize', scheduleResize);
    els.more.addEventListener('mouseenter', positionOptions);
    els.more.addEventListener('focusin', positionOptions);
    resize();
    return () => {
      observer.disconnect();
      mutator.disconnect();
      els.options.removeEventListener('toggle', positionOptions);
      window.removeEventListener('resize', scheduleResize);
      els.more.removeEventListener('mouseenter', positionOptions);
      els.more.removeEventListener('focusin', positionOptions);
      if (frame) cancelAnimationFrame(frame);
      if (els.options.matches(':popover-open')) els.options.hidePopover();
      if (compact) {
        for (const { node, anchor } of controls) anchor.after(node);
      }
    };
  }

  function onInput() {
    autoGrow();
    updateSendState();
  }

  function onInputKeydown(event) {
    if (event.key !== 'Enter' || event.shiftKey || composing || event.isComposing) return;
    event.preventDefault();
    submit();
  }

  function onCompositionStart() { composing = true; }
  function onCompositionEnd() { composing = false; }
  function onSendClick() { submit(); }
  function onAddFolder() {
    if (busy) return;
    toggleProjectPopover();
  }
  function onProjectButtonClick() {
    if (busy) return;
    toggleProjectPopover();
  }
  function onProjectAdd() {
    notify('演示模式：不会打开系统文件夹选择器；真实磁盘授权由宿主处理。');
    closeProjectPopover();
  }
  function onSearchClick() {
    notify('演示模式：搜索本机由宿主经 HostBridge 执行，界面不直接读取文件。');
  }
  function onVerifyClick() { onToggleButton(els.verify); }
  function onCodeClick() { onToggleButton(els.code); }
  function onWebClick() { onToggleButton(els.web); }
  function onAcademicClick() { onToggleButton(els.academic); }

  const unsubscribe = bridge.subscribeEvents(event => {
    if (event?.type === 'snapshot') {
      snapshot = bridge.getSnapshot();
      syncSnapshot();
    } else if (event?.type === 'notice') {
      notify(event.message);
    } else if (event?.type === 'task.finished') {
      notify(`合成任务 ${event.taskId} 状态：${event.status}`);
    }
  });

  els.input.addEventListener('input', onInput);
  els.input.addEventListener('keydown', onInputKeydown);
  els.input.addEventListener('compositionstart', onCompositionStart);
  els.input.addEventListener('compositionend', onCompositionEnd);
  els.send.addEventListener('click', onSendClick);
  els.addFolder?.addEventListener('click', onAddFolder);
  els.projectButton?.addEventListener('click', onProjectButtonClick);
  els.projectAdd?.addEventListener('click', onProjectAdd);
  els.search?.addEventListener('click', onSearchClick);
  els.verify?.addEventListener('click', onVerifyClick);
  els.code?.addEventListener('click', onCodeClick);
  els.web?.addEventListener('click', onWebClick);
  els.academic?.addEventListener('click', onAcademicClick);
  els.mode?.addEventListener('change', onModeChange);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);

  refreshResearchVisibility();
  autoGrow();
  syncSnapshot();
  if (!els.note?.textContent) {
    if (els.note) els.note.textContent = '演示环境 · 数据为合成内容；提交只走 Mock HostBridge，不访问网络或本机文件。';
  }
  responsiveController = initResponsiveToolbar();

  return {
    submit,
    setNote: notify,
    getState: () => ({
      busy,
      compact,
      projectOpen,
      snapshot: bridge.getSnapshot()
    }),
    destroy() {
      unsubscribe?.();
      responsiveController?.();
      els.input.removeEventListener('input', onInput);
      els.input.removeEventListener('keydown', onInputKeydown);
      els.input.removeEventListener('compositionstart', onCompositionStart);
      els.input.removeEventListener('compositionend', onCompositionEnd);
      els.send.removeEventListener('click', onSendClick);
      els.addFolder?.removeEventListener('click', onAddFolder);
      els.projectButton?.removeEventListener('click', onProjectButtonClick);
      els.projectAdd?.removeEventListener('click', onProjectAdd);
      els.search?.removeEventListener('click', onSearchClick);
      els.verify?.removeEventListener('click', onVerifyClick);
      els.code?.removeEventListener('click', onCodeClick);
      els.web?.removeEventListener('click', onWebClick);
      els.academic?.removeEventListener('click', onAcademicClick);
      els.mode?.removeEventListener('change', onModeChange);
      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    }
  };
}