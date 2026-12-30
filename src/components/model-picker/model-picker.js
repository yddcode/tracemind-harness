import {
  badgesOf,
  captionOf,
  currentReasoning,
  formatContext,
  formatRate,
  groupModels,
  iconClassOf,
  nextReasoning,
  providerLabel,
  selectedModelOf,
  statusOf
} from './model-data.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const byId = id => document.getElementById(id);

function starIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M12 3.2l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z');
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createModelPicker({
  bridge,
  onSettings = null,
  onNotice = null
} = {}) {
  if (!bridge || typeof bridge.getSnapshot !== 'function' || typeof bridge.invoke !== 'function') {
    throw new TypeError('createModelPicker 需要 HostBridge');
  }
  const els = {
    select: byId('model-select'),
    trigger: byId('model-picker-trigger'),
    picker: byId('model-picker'),
    name: byId('model-picker-name'),
    dot: byId('selected-model-dot'),
    reasoning: byId('reasoning-select'),
    settings: byId('btn-model-settings')
  };
  if (!els.select || !els.trigger || !els.picker) {
    throw new Error('模型选择器缺少必要 DOM：model-select / model-picker-trigger / model-picker');
  }

  let snapshot = bridge.getSnapshot();
  let activeId = selectedModelOf(snapshot)?.id || null;
  let currentOptions = [];
  let refreshing = false;
  let restoreFocusOnClose = false;

  const supportsPopover = typeof els.picker.showPopover === 'function';

  const shell = el('div', 'mp-shell');
  const detail = el('div', 'mp-detail');
  detail.setAttribute('aria-live', 'polite');
  const menu = el('div', 'mp-menu');
  const options = el('div', 'mp-options');
  options.setAttribute('role', 'listbox');
  options.setAttribute('aria-label', '模型列表');
  options.tabIndex = -1;

  const localControls = el('div', 'mp-local-controls');
  const localNote = el('p', 'mp-local-note', '本机模型由宿主经 HostBridge 提供，界面不会直接访问本机端口。');
  localNote.id = 'mp-local-note';
  const refreshButton = el('button', '', '重新检测本机模型');
  refreshButton.type = 'button';
  refreshButton.id = 'mp-refresh';
  localControls.append(localNote, refreshButton);

  const footer = el('div', 'mp-footer');
  const settingsButton = el('button', 'mp-custom-model');
  settingsButton.type = 'button';
  settingsButton.id = 'mp-settings';
  settingsButton.append(starIcon(), el('span', '', '配置自定义模型'));
  footer.append(settingsButton);

  menu.append(options, localControls, footer);
  shell.append(detail, menu);
  els.picker.replaceChildren(shell);
  els.picker.setAttribute('role', 'dialog');
  els.picker.setAttribute('aria-label', '选择对话模型');
  els.picker.tabIndex = -1;

  function notify(message) {
    if (typeof onNotice === 'function') onNotice(String(message || ''));
  }

  function isOpen() {
    return supportsPopover
      ? els.picker.matches(':popover-open')
      : els.picker.classList.contains('open');
  }

  function modelById(id) {
    return snapshot.models.find(model => model.id === id) || null;
  }

  function updateTrigger(model) {
    els.name.textContent = model ? model.label : '选择模型';
    if (els.dot) {
      els.dot.replaceChildren(starIcon());
      els.dot.dataset.provider = model?.provider || '';
      els.dot.className = `model-dot ${model ? iconClassOf(model) : ''}`.trim();
    }
  }

  function populateSelect() {
    const groupNodes = groupModels(snapshot.models).map(group => {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.name;
      for (const model of group.models) {
        const option = document.createElement('option');
        option.value = model.id;
        option.textContent = model.label;
        option.disabled = model.online === false;
        optgroup.append(option);
      }
      return optgroup;
    });
    els.select.replaceChildren(...groupNodes);
    const selected = selectedModelOf(snapshot);
    els.select.value = selected?.id || '';
    if (els.reasoning) {
      els.reasoning.replaceChildren(...snapshot.reasoningEfforts.map(effort => {
        const option = document.createElement('option');
        option.value = effort.id;
        option.textContent = effort.label;
        return option;
      }));
      els.reasoning.value = snapshot.reasoningEffort || snapshot.reasoningEfforts[0]?.id || '';
    }
  }

  function detailRow(label, valueNode, className = '') {
    const row = el('div', `mp-detail-row ${className}`.trim());
    row.append(el('span', 'mp-detail-label', label), valueNode);
    return row;
  }

  function renderDetail(model) {
    detail.replaceChildren();
    if (!model) {
      detail.append(el('p', 'mp-detail-empty', '没有可用的模型条目。'));
      return;
    }

    const head = el('div', 'mp-detail-head');
    const icon = el('div', `mp-icon mp-detail-icon ${iconClassOf(model)}`);
    icon.append(starIcon());
    const titles = el('div', 'mp-detail-titles');
    titles.append(
      el('div', 'mp-detail-title', model.label),
      el('div', 'mp-detail-provider', captionOf(model))
    );
    head.append(icon, titles);
    detail.append(head);

    const desc = el('p', 'mp-detail-desc', model.description || '该模型由宿主提供，暂无补充说明。');
    detail.append(desc);

    const meta = el('div', 'mp-detail-meta');
    meta.append(detailRow('消耗速度', el('span', 'mp-detail-value', formatRate(model.rate))));

    const status = statusOf(model);
    const statusValue = el('span', `mp-detail-value mp-${status.tone}`, status.label);
    meta.append(detailRow('可用状态', statusValue));

    const efforts = snapshot.reasoningEfforts || [];
    const current = currentReasoning(efforts, snapshot.reasoningEffort);
    if (model.reasoning !== false && efforts.length) {
      const action = el('button', 'mp-detail-row mp-detail-action');
      action.type = 'button';
      action.disabled = efforts.length < 2;
      action.setAttribute('aria-label', `切换思考强度，当前${current?.label || '未设置'}`);
      const value = el('span', 'mp-detail-value');
      value.append(el('span', '', current?.label || '未设置'), el('span', 'mp-detail-chev', '›'));
      action.append(el('span', 'mp-detail-label', '思考强度'), value);
      action.addEventListener('click', cycleReasoning);
      meta.append(action);
    } else {
      meta.append(detailRow('思考强度', el('span', 'mp-detail-value mp-muted', '该模型不支持')));
    }

    meta.append(detailRow('上下文窗口', el('span', 'mp-detail-value', formatContext(model.contextLength))));
    detail.append(meta);
  }

  function buildOption(model) {
    const option = el('div', 'mp-option');
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(snapshot.selectedModel === model.id));
    option.setAttribute('aria-disabled', String(model.online === false));
    option.dataset.modelId = model.id;
    option.tabIndex = -1;

    const icon = el('div', `mp-icon ${iconClassOf(model)}`);
    icon.append(starIcon());
    const info = el('div', 'mp-info');
    info.append(
      el('div', 'mp-title', model.label),
      el('div', 'mp-caption', captionOf(model) || providerLabel(model.provider))
    );
    const tags = el('div', 'mp-tags');
    for (const badge of badgesOf(model)) {
      const toneClass = badge.tone === 'free' ? 'mp-tag-free'
        : badge.tone === 'warn' ? 'mp-tag-warn'
          : badge.tone === 'new' ? 'mp-tag-new'
            : 'mp-tag-rate';
      tags.append(el('span', `mp-tag ${toneClass}`, badge.text));
    }
    const check = el('span', 'mp-check', '✓');
    option.append(icon, info, tags, check);

    option.addEventListener('mouseenter', () => setActive(model.id));
    option.addEventListener('focus', () => setActive(model.id));
    option.addEventListener('click', () => {
      if (model.online === false) {
        notify(`「${model.label}」当前未连接，无法选择。`);
        return;
      }
      chooseModel(model.id);
    });
    return option;
  }

  function renderOptions() {
    options.replaceChildren();
    currentOptions = [];
    for (const group of groupModels(snapshot.models)) {
      const groupNode = el('div', 'mp-group');
      const heading = el('div', 'mp-heading');
      heading.append(
        el('span', '', group.name),
        el('span', 'mp-kind', `${group.models.length} 个`)
      );
      groupNode.append(heading);
      for (const model of group.models) {
        const option = buildOption(model);
        if (model.id === activeId) option.classList.add('mp-focus');
        groupNode.append(option);
        currentOptions.push({ model, element: option });
      }
      options.append(groupNode);
    }
    if (!currentOptions.length) {
      options.append(el('p', 'mp-detail-empty', '暂无模型条目'));
    }
  }

  function setActive(id) {
    if (!modelById(id)) return;
    if (activeId === id) {
      renderDetail(modelById(id));
      return;
    }
    activeId = id;
    for (const { model, element } of currentOptions) {
      element.classList.toggle('mp-focus', model.id === id);
    }
    renderDetail(modelById(id));
  }

  function focusOption(id, { scroll = true } = {}) {
    const target = currentOptions.find(item => item.model.id === id && item.model.online !== false)
      || currentOptions.find(item => item.model.online !== false)
      || currentOptions[0];
    if (!target) {
      options.focus();
      return;
    }
    target.element.focus({ preventScroll: true });
    setActive(target.model.id);
    if (scroll) target.element.scrollIntoView({ block: 'nearest' });
  }

  function render({ preserveFocus = false } = {}) {
    snapshot = bridge.getSnapshot();
    populateSelect();
    const selected = selectedModelOf(snapshot);
    if (!activeId || !modelById(activeId)) activeId = selected?.id || snapshot.models[0]?.id || null;
    const hadFocus = options.contains(document.activeElement) || detail.contains(document.activeElement);
    updateTrigger(selected);
    renderOptions();
    renderDetail(modelById(activeId));
    if (isOpen() && (hadFocus || preserveFocus)) {
      const focusedOption = options.querySelector('.mp-option:focus');
      if (focusedOption?.dataset.modelId) activeId = focusedOption.dataset.modelId;
      else focusOption(activeId, { scroll: false });
    }
    if (isOpen()) position();
  }

  function position() {
    if (!isOpen()) return;
    const triggerRect = els.trigger.getBoundingClientRect();
    const width = ElsWidth();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const left = Math.max(10, Math.min(viewportWidth - width - 10, triggerRect.right - width));
    const availableHeight = Math.max(220, Math.min(560, triggerRect.top - 20));
    els.picker.style.maxHeight = `${Math.floor(availableHeight)}px`;
    els.picker.style.left = `${Math.round(left)}px`;
    els.picker.style.top = `${Math.round(Math.max(10, triggerRect.top - Math.min(els.picker.offsetHeight || 420, availableHeight) - 10))}px`;
  }

  function ElsWidth() {
    const width = els.picker.offsetWidth || 588;
    return Math.min(width, (window.innerWidth || document.documentElement.clientWidth) - 20);
  }

  async function chooseModel(modelId) {
    const model = modelById(modelId);
    if (!model || model.online === false) return;
    const previous = els.select.value;
    els.select.value = modelId;
    try {
      await bridge.invoke('model.select', { modelId });
      snapshot = bridge.getSnapshot();
      els.select.dispatchEvent(new Event('change', { bubbles: true }));
      render();
      closePicker({ restoreFocus: true });
    } catch (error) {
      els.select.value = previous;
      notify(error?.message || '切换模型失败');
    }
  }

  async function selectReasoning(effortId) {
    const previous = snapshot.reasoningEffort;
    try {
      await bridge.invoke('reasoning.select', { effortId });
      snapshot = bridge.getSnapshot();
      els.reasoning.dispatchEvent(new Event('change', { bubbles: true }));
      render({ preserveFocus: true });
    } catch (error) {
      els.reasoning.value = previous;
      notify(error?.message || '切换思考强度失败');
    }
  }

  async function cycleReasoning() {
    const next = nextReasoning(snapshot.reasoningEfforts, snapshot.reasoningEffort);
    if (!next) return;
    await selectReasoning(next.id);
  }

  async function refreshLocalModels() {
    if (refreshing) return;
    refreshing = true;
    refreshButton.disabled = true;
    localNote.textContent = '正在经 HostBridge 检测本机模型…';
    try {
      const result = await bridge.invoke('models.refresh-local', {});
      snapshot = bridge.getSnapshot();
      render({ preserveFocus: true });
      localNote.textContent = `检测完成：${result.found ?? 0} 个合成本机模型。`;
    } catch (error) {
      localNote.textContent = error?.message || '本机模型检测失败';
    } finally {
      refreshing = false;
      refreshButton.disabled = false;
    }
  }

  function openSettings() {
    if (typeof onSettings === 'function') {
      onSettings();
      return;
    }
    Promise.resolve(bridge.invoke('settings.open', {})).catch(error => notify(error?.message || '无法打开设置'));
  }

  function afterOpen() {
    els.trigger.setAttribute('aria-expanded', 'true');
    render();
    requestAnimationFrame(() => {
      position();
      // Focus the actual option so keyboard users start at the selected model.
      const focused = currentOptions.find(item => item.model.id === activeId && item.model.online !== false)
        || currentOptions.find(item => item.model.online !== false);
      if (focused) {
        focused.element.focus({ preventScroll: true });
        setActive(focused.model.id);
        focused.element.scrollIntoView({ block: 'nearest' });
      } else {
        options.focus({ preventScroll: true });
      }
    });
  }

  function afterClose() {
    els.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocusOnClose) {
      restoreFocusOnClose = false;
      els.trigger.focus();
    }
  }

  function openPicker() {
    if (isOpen()) return;
    if (supportsPopover) els.picker.showPopover();
    else els.picker.classList.add('open');
    afterOpen();
  }

  function closePicker({ restoreFocus = false } = {}) {
    restoreFocusOnClose = restoreFocus;
    if (!isOpen()) return;
    if (supportsPopover) els.picker.hidePopover();
    else {
      els.picker.classList.remove('open');
      afterClose();
    }
  }

  function enabledOptions() {
    return currentOptions.filter(item => item.model.online !== false);
  }

  function moveActive(step) {
    const list = enabledOptions();
    if (!list.length) return;
    const index = list.findIndex(item => item.model.id === activeId);
    const next = list[(index + step + list.length) % list.length];
    activeId = next.model.id;
    for (const { model, element } of currentOptions) element.classList.toggle('mp-focus', model.id === next.model.id);
    renderDetail(next.model);
    next.element.focus({ preventScroll: false });
  }

  function onPickerKeydown(event) {
    if (!isOpen()) return;
    if (event.target.closest?.('.mp-detail-action') && event.key !== 'Escape') return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveActive(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveActive(-1);
        break;
      case 'Home': {
        event.preventDefault();
        const first = enabledOptions()[0];
        if (first) {
          activeId = first.model.id;
          renderDetail(first.model);
          first.element.focus();
        }
        break;
      }
      case 'End': {
        event.preventDefault();
        const list = enabledOptions();
        const last = list[list.length - 1];
        if (last) {
          activeId = last.model.id;
          renderDetail(last.model);
          last.element.focus();
        }
        break;
      }
      case 'Enter':
      case ' ': {
        const target = event.target.closest?.('.mp-option');
        if (!target || target.getAttribute('aria-disabled') === 'true') return;
        event.preventDefault();
        chooseModel(target.dataset.modelId);
        break;
      }
      case 'Escape':
        event.preventDefault();
        closePicker({ restoreFocus: true });
        break;
      case 'Tab':
        closePicker({ restoreFocus: false });
        break;
      default:
        break;
    }
  }

  function onPopoverToggle() {
    if (isOpen()) afterOpen();
    else afterClose();
  }

  function onDocumentPointerDown(event) {
    if (!isOpen()) return;
    if (els.trigger.contains(event.target) || els.picker.contains(event.target)) return;
    closePicker({ restoreFocus: false });
  }

  function onViewportChange() {
    if (isOpen()) position();
  }

  function onTriggerClick() {
    if (isOpen()) closePicker({ restoreFocus: true });
    else openPicker();
  }

  function onTriggerKeydown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openPicker();
    }
  }

  function onSettingsClick() {
    closePicker({ restoreFocus: false });
    openSettings();
  }

  function onExternalSettingsClick() {
    openSettings();
  }

  function onReasoningChange() {
    if (!els.reasoning?.value) return;
    selectReasoning(els.reasoning.value);
  }

  const unsubscribe = bridge.subscribeEvents(event => {
    if (event?.type === 'snapshot') {
      snapshot = bridge.getSnapshot();
      render({ preserveFocus: isOpen() });
    } else if (event?.type === 'notice') {
      notify(event.message);
    }
  });

  els.trigger.addEventListener('click', onTriggerClick);
  els.trigger.addEventListener('keydown', onTriggerKeydown);
  els.picker.addEventListener('keydown', onPickerKeydown);
  els.picker.addEventListener('toggle', onPopoverToggle);
  els.settings?.addEventListener('click', onExternalSettingsClick);
  els.reasoning?.addEventListener('change', onReasoningChange);
  refreshButton.addEventListener('click', refreshLocalModels);
  settingsButton.addEventListener('click', onSettingsClick);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);

  render();

  return {
    render,
    open: openPicker,
    close: closePicker,
    refreshLocalModels,
    getState: () => ({
      activeId,
      open: isOpen(),
      selectedModel: snapshot.selectedModel,
      reasoningEffort: snapshot.reasoningEffort
    }),
    destroy() {
      unsubscribe?.();
      els.trigger.removeEventListener('click', onTriggerClick);
      els.trigger.removeEventListener('keydown', onTriggerKeydown);
      els.picker.removeEventListener('keydown', onPickerKeydown);
      els.picker.removeEventListener('toggle', onPopoverToggle);
      els.settings?.removeEventListener('click', onExternalSettingsClick);
      els.reasoning?.removeEventListener('change', onReasoningChange);
      refreshButton.removeEventListener('click', refreshLocalModels);
      settingsButton.removeEventListener('click', onSettingsClick);
      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    }
  };
}