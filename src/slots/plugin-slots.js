import {validateManifest} from '../../packages/plugin-sdk/src/manifest.mjs';
import {listUiContributions} from '../../packages/plugin-sdk/src/slots.mjs';
import {validateAgentEvent} from '../../packages/plugin-sdk/src/events.mjs';

const blocks = new Map([
  ['sidebar.item', ['open']], ['knowledge.panel', ['documents', 'empty']],
  ['task.panel', ['progress']], ['message.card', ['receipts', 'pending']],
  ['settings.section', ['privacy']]
]);

// Trusted registrations bind a specific package, contribution, slot and entry.
// An untrusted path is a lookup key only. It never becomes a script or worker URL.
export function registry(manifests, allowed) {
  const seen = new Set();
  const verified = manifests.map(raw => {
    const m = validateManifest(raw);
    if (m.kind !== 'ui' || seen.has(m.id)) throw Error('必须使用唯一的 UI 插件');
    seen.add(m.id);
    return m;
  });
  return Object.freeze(listUiContributions(verified).map(item => {
    if (!allowed.some(a => a.pluginId === item.pluginId && a.slot === item.slot &&
                           a.id === item.id && a.entry === item.entry)) throw Error('未登记的界面入口');
    return item;
  }));
}

// Only the host can turn a tool call + result + receipt verification into a fact.
export function readReceipts({ledgerId, scopeId, events}) {
  const calls = new Map();
  const receipts = new Map();
  let seq = 0;
  for (const raw of events) {
    const e = validateAgentEvent(raw);
    if (e.scopeId !== scopeId || e.ledgerId !== ledgerId || e.seq !== ++seq) throw Error('任务范围或事件序号已变化');
    if (e.type === 'tool_call') {
      if (calls.has(e.callId)) throw Error('重复调用');
      calls.set(e.callId, {tool:e.tool, round:e.round});
    }
    if (e.type !== 'tool_result' && !(e.type === 'verification' && e.level === 'receipt')) continue;
    const call = calls.get(e.callId);
    if (!call || call.round !== e.round || call.tool !== e.tool || !e.receiptId) throw Error('无法匹配工具调用');
    if (e.type === 'tool_result') {
      if (call.receipt || receipts.has(e.receiptId)) throw Error('重复回执');
      call.receipt = e.receiptId;
      const state = e.stopped ? '已取消' : e.timedOut ? '已超时' :
        (!e.ok || (e.exitCode !== null && e.exitCode !== 0)) ? '执行失败' : '待核验';
      receipts.set(e.receiptId,{round:e.round, tool:e.tool, state, exitCode:e.exitCode});
    } else {
      if (call.receipt !== e.receiptId || call.checked) throw Error('回执核验不匹配');
      call.checked = true;
      const result = receipts.get(e.receiptId);
      if (result.state === '待核验') result.state = e.ok ? '回执已核验' : '核验失败';
    }
  }
  return Object.freeze([...receipts.values()].map(Object.freeze));
}

// A view is bound to one live host selection. Replacing it terminates all previous
// workers before any new rendering. Each worker gets counts only, never events.
export function createSlotHost({manifests, allowed, render, clear, failure,
  start = () => new Worker(new URL('./plugin-slots.worker.js', import.meta.url), {type:'module'}), timeout = 5000}) {
  const items = registry(manifests, allowed);
  const jobs = new Set();
  let revision = 0;
  function revoke() {
    revision++;
    for (const end of jobs) end();
    clear();
  }
  function show({scopeId, ledgerId, events, selected}) {
    revoke();
    const current = revision;
    if (!scopeId || !ledgerId || !Array.isArray(selected)) throw Error('缺少本轮范围');
    const documents = Object.freeze(selected.map(name => {
      if (typeof name !== 'string' || !name.trim() || /[\\/]/.test(name)) throw Error('只接收展示名称');
      return name;
    }));
    const receipts = readReceipts({ledgerId,scopeId,events});
    const view = Object.freeze({documents, receipts});
    for (const item of items) {
      if (current !== revision) break;
      let worker, timer;
      function finish() {
        if (!jobs.delete(finish)) return false;
        clearTimeout(timer);
        worker?.terminate();
        return current === revision;
      }
      function reject() { if (finish()) failure(item); }
      jobs.add(finish);
      try {
        worker = start(item);
        timer = setTimeout(reject,timeout);
        worker.onerror = reject;
        worker.onmessageerror = reject;
        worker.onmessage = ({data}) => {
          if (!finish()) return;
          if (!data || data.revision !== current || Object.keys(data).length !== 2 ||
              !Array.isArray(data.blocks) || data.blocks.length !== 1 ||
              !blocks.get(item.slot).includes(data.blocks[0])) return failure(item);
          const block = data.blocks[0];
          if ((item.slot === 'knowledge.panel' && (block === 'empty') !== !documents.length) ||
              (item.slot === 'message.card' && (block === 'pending') !== !receipts.length)) return failure(item);
          render(item,block,view);
        };
        worker.postMessage({revision:current,slot:item.slot,selected:documents.length,receipts:receipts.length});
      } catch { reject(); }
    }
  }
  return Object.freeze({items,show,revoke});
}
