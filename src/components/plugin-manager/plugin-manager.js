import {
  PLUGIN_FILTERS,
  PLUGIN_KIND_LABELS,
  filterPlugins,
  permissionLabel,
  pluginKindLabel,
  summarizePlugins
} from './plugin-data.js';

const byId = id => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function riskLabel(risk) {
  return risk === 'confirm' ? '需确认' : '只读';
}

export function createPluginManager({
  bridge,
  onNotice = null,
  onOpenSlots = null
} = {}) {
  if (!bridge || typeof bridge.getSnapshot !== 'function' || typeof bridge.invoke !== 'function') {
    throw new TypeError('createPluginManager 需要 HostBridge');
  }
  const els = {
    dialog: byId('plugin-demo'),
    list: byId('plugin-list'),
    summary: byId('plugin-summary'),
    filters: byId('plugin-filters'),
    footer: byId('plugin-footer'),
    close: byId('plugin-close'),
    manageSlots: byId('plugin-open-slots')
  };
  if (!els.dialog || !els.list || !els.summary || !els.filters) {
    throw new Error('插件管理器缺少必要 DOM');
  }

  let filter = 'all';
  let destroyed = false;
  const pending = new Set();

  function notify(message) {
    if (typeof onNotice === 'function') onNotice(String(message || ''));
  }

  function renderSummary(plugins) {
    const summary = summarizePlugins(plugins);
    els.summary.replaceChildren();
    const addStat = (label, value, tone = '') => {
      const stat = el('span', `plugin-stat ${tone}`.trim());
      stat.append(el('strong', '', String(value)), el('span', '', label));
      els.summary.append(stat);
    };
    addStat('个插件', summary.total);
    addStat('已启用', summary.enabled, 'plugin-stat-ok');
    addStat('已停用', summary.disabled, summary.disabled ? 'plugin-stat-off' : '');
    const kinds = Object.keys(PLUGIN_KIND_LABELS)
      .map(kind => `${PLUGIN_KIND_LABELS[kind]} ${summary.byKind[kind].enabled}/${summary.byKind[kind].total}`)
      .join(' · ');
    els.summary.append(el('span', 'plugin-kind-summary', kinds));
  }

  function renderFilters(plugins) {
    const summary = summarizePlugins(plugins);
    els.filters.replaceChildren();
    for (const item of PLUGIN_FILTERS) {
      const count = item === 'all' ? summary.total : summary.byKind[item]?.total ?? 0;
      const button = el('button', 'plugin-filter', `${item === 'all' ? '全部' : pluginKindLabel(item)} ${count}`);
      button.type = 'button';
      button.dataset.filter = item;
      button.setAttribute('aria-pressed', String(filter === item));
      button.addEventListener('click', () => {
        filter = item;
        render();
      });
      els.filters.append(button);
    }
  }

  function contributionItems(plugin) {
    const rows = [];
    for (const tool of plugin.tools || []) {
      const row = el('li', 'plugin-contrib-row');
      row.dataset.contribution = 'tool';
      row.append(
        el('code', '', tool.name),
        el('span', `plugin-badge ${tool.risk === 'confirm' ? 'plugin-badge-confirm' : 'plugin-badge-read'}`, riskLabel(tool.risk)),
        el('span', 'plugin-small', permissionLabel(tool.permission)),
        el('span', 'plugin-small', tool.description)
      );
      rows.push(row);
    }
    for (const item of plugin.ui || []) {
      const row = el('li', 'plugin-contrib-row');
      row.dataset.contribution = 'ui';
      row.append(
        el('code', '', item.slot),
        el('span', '', item.title),
        el('span', 'plugin-small', item.entry)
      );
      rows.push(row);
    }
    for (const engine of plugin.engines || []) {
      const row = el('li', 'plugin-contrib-row');
      row.dataset.contribution = 'engine';
      row.append(
        el('code', '', engine.id),
        el('span', '', `${engine.name} · ${engine.transport === 'local' ? '本机' : '云端'}`)
      );
      rows.push(row);
    }
    for (const source of plugin.knowledgeSources || []) {
      const row = el('li', 'plugin-contrib-row');
      row.dataset.contribution = 'knowledge';
      row.append(el('code', '', source.id), el('span', '', source.name));
      rows.push(row);
    }
    return rows;
  }

  function renderCard(plugin) {
    const card = el('article', `plugin-card${plugin.enabled ? '' : ' plugin-card-off'}`);
    card.dataset.pluginId = plugin.id;
    card.dataset.kind = plugin.kind;
    card.dataset.enabled = String(Boolean(plugin.enabled));

    const head = el('header', 'plugin-card-head');
    const identity = el('div', 'plugin-identity');
    const kind = el('span', 'plugin-kind', pluginKindLabel(plugin.kind));
    kind.dataset.kind = plugin.kind;
    const title = el('h3', '', plugin.name);
    const meta = el('span', 'plugin-meta', `${plugin.id} · v${plugin.version}`);
    identity.append(title, meta);
    const state = el('span', `plugin-state ${plugin.enabled ? 'plugin-state-on' : 'plugin-state-off'}`,
      plugin.enabled ? '已启用' : '已停用');
    head.append(kind, identity, state);
    card.append(head);

    card.append(el('p', 'plugin-desc', plugin.description));

    const perms = el('div', 'plugin-perms');
    perms.dataset.permissions = plugin.permissions.join(',');
    if (plugin.permissions.length) {
      for (const permission of plugin.permissions) {
        const chip = el('span', 'plugin-perm', permissionLabel(permission));
        chip.title = permission;
        chip.dataset.permission = permission;
        perms.append(chip);
      }
    } else {
      perms.append(el('span', 'plugin-perm plugin-perm-none', '无宿主权限'));
    }
    card.append(perms);

    const contributions = contributionItems(plugin);
    if (contributions.length) {
      const list = el('ul', 'plugin-contrib');
      list.append(...contributions);
      card.append(list);
    }

    const footer = el('div', 'plugin-card-footer');
    const button = el('button', 'plugin-toggle', plugin.enabled ? '停用' : '启用');
    button.type = 'button';
    button.dataset.pluginId = plugin.id;
    button.setAttribute('aria-pressed', String(Boolean(plugin.enabled)));
    button.disabled = pending.has(plugin.id);
    button.addEventListener('click', () => toggle(plugin.id, !plugin.enabled));
    footer.append(button);
    card.append(footer);
    return card;
  }

  function render() {
    if (destroyed) return;
    const plugins = bridge.getSnapshot().plugins || [];
    renderSummary(plugins);
    renderFilters(plugins);
    els.list.replaceChildren();
    const visible = filterPlugins(plugins, filter);
    if (!visible.length) {
      els.list.append(el('p', 'plugin-empty', '当前筛选下没有插件条目。'));
      return;
    }
    for (const plugin of visible) els.list.append(renderCard(plugin));
  }

  async function toggle(pluginId, enabled) {
    if (pending.has(pluginId)) return;
    pending.add(pluginId);
    render();
    try {
      await bridge.invoke('plugin.set-enabled', { pluginId, enabled });
      notify(enabled ? `已启用插件：${pluginId}` : `已停用插件：${pluginId}`);
    } catch (error) {
      notify(`插件状态更新失败：${error?.message || '未知错误'}`);
    } finally {
      pending.delete(pluginId);
      render();
    }
  }

  function open() {
    if (!els.dialog.open) els.dialog.showModal();
    render();
  }

  function close() {
    if (els.dialog.open) els.dialog.close();
  }

  const unsubscribe = bridge.subscribeEvents(event => {
    if (event?.type === 'snapshot' && event.reason === 'plugins') render();
  });

  els.close?.addEventListener('click', close);
  els.manageSlots?.addEventListener('click', () => {
    close();
    if (typeof onOpenSlots === 'function') onOpenSlots();
  });
  els.dialog.addEventListener('click', event => {
    if (event.target === els.dialog) close();
  });
  els.dialog.addEventListener('close', () => {
    if (els.footer && !els.footer.dataset.staticNote) {
      els.footer.textContent = '合成插件目录 · 启停仅影响本演示的槽位注册，不安装或执行第三方代码。';
    }
  });

  if (els.footer) {
    els.footer.textContent = '合成插件目录 · 启停仅影响本演示的槽位注册，不安装或执行第三方代码。';
    els.footer.dataset.staticNote = '1';
  }
  render();

  return Object.freeze({
    open,
    close,
    render,
    openSlots: () => onOpenSlots?.(),
    destroy() {
      destroyed = true;
      unsubscribe?.();
      if (els.dialog.open) els.dialog.close();
    }
  });
}