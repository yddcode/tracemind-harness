import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { layout } from '../src/slots/plugin-slots.worker.js';
import { createSlotHost, readReceipts, registry } from '../src/slots/plugin-slots.js';
import { createMockBridge } from '../src/bridge/mock-bridge.js';
import { validateAgentEvent } from '../packages/plugin-sdk/src/events.mjs';

const slotsSource = readFileSync(new URL('../src/slots/plugin-slots.js', import.meta.url), 'utf8');

test('Worker 内置布局只返回槽位允许的块名称', () => {
  assert.deepEqual(layout({ slot: 'sidebar.item', selected: 2, receipts: 1 }), ['open']);
  assert.deepEqual(layout({ slot: 'knowledge.panel', selected: 2, receipts: 1 }), ['documents']);
  assert.deepEqual(layout({ slot: 'knowledge.panel', selected: 0, receipts: 0 }), ['empty']);
  assert.deepEqual(layout({ slot: 'task.panel', selected: 2, receipts: 1 }), ['progress']);
  assert.deepEqual(layout({ slot: 'message.card', selected: 2, receipts: 1 }), ['receipts']);
  assert.deepEqual(layout({ slot: 'message.card', selected: 2, receipts: 0 }), ['pending']);
  assert.deepEqual(layout({ slot: 'settings.section', selected: 0, receipts: 0 }), ['privacy']);
  assert.throws(() => layout({ slot: 'hidden.overlay', selected: 0, receipts: 0 }), /未知槽位/);
});

test('槽位状态来自合成宿主，公开事件与回执核对通过', () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  assert.equal(state.manifests.length, 5);
  assert.equal(state.allowed.length, 5);
  assert.equal(state.selected.length, 2);
  assert.ok(Object.isFrozen(state));
  for (const event of state.events) validateAgentEvent(event);
  const receipts = readReceipts(state);
  assert.equal(receipts.length, 1);
  assert.deepEqual(receipts[0], { round: 1, tool: 'knowledge.search', state: '回执已核验', exitCode: 0 });
  const valid = registry(state.manifests, state.allowed);
  assert.equal(valid.length, 5);
  assert.equal(new Set(valid.map(item => item.slot)).size, 5);
  bridge.close();
});

test('回执核对拒绝乱序、错配与重复', () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  const badScope = {
    ...state,
    events: state.events.map((event, index) => index === 1 ? { ...event, scopeId: 'other-scope' } : event)
  };
  assert.throws(() => readReceipts(badScope), /任务范围或事件序号/);

  const wrongSeq = {
    ...state,
    events: state.events.map((event, index) => index === 2 ? { ...event, seq: 9 } : event)
  };
  assert.throws(() => readReceipts(wrongSeq), /任务范围或事件序号/);

  const duplicateReceipt = {
    ...state,
    events: [
      ...state.events.slice(0, 4),
      { ...state.events[2], seq: 5 },
      { ...state.events[3], seq: 6 },
      { ...state.events[4], seq: 7 }
    ]
  };
  assert.throws(() => readReceipts(duplicateReceipt), /重复回执/);
  bridge.close();
});

test('槽位宿主向 Worker 只发送计数，并在渲染前清空上一轮', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  const renders = [];
  const failures = [];
  const workers = [];
  let clears = 0;
  const host = createSlotHost({
    manifests: state.manifests,
    allowed: state.allowed,
    render(item, block, view) {
      renders.push({ slot: item.slot, block, view });
    },
    clear() {
      clears += 1;
    },
    failure(item) {
      failures.push(item.slot);
    },
    timeout: 200,
    start() {
      let terminated = false;
      const worker = {
        postMessage(message) {
          assert.deepEqual(Object.keys(message).sort(), ['receipts', 'revision', 'selected', 'slot']);
          assert.equal(typeof message.selected, 'number');
          assert.equal(typeof message.receipts, 'number');
          queueMicrotask(() => {
            worker.onmessage?.({
              data: {
                revision: message.revision,
                blocks: layout({ slot: message.slot, selected: message.selected, receipts: message.receipts })
              }
            });
          });
        },
        terminate() {
          terminated = true;
        },
        get terminated() {
          return terminated;
        }
      };
      workers.push(worker);
      return worker;
    }
  });
  host.show(state);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(clears, 1);
  assert.equal(failures.length, 0);
  assert.equal(renders.length, 5);
  assert.equal(workers.length, 5);
  assert.ok(workers.every(worker => worker.terminated));

  const bySlot = Object.fromEntries(renders.map(entry => [entry.slot, entry]));
  assert.equal(bySlot['knowledge.panel'].block, 'documents');
  assert.deepEqual(bySlot['knowledge.panel'].view.documents, ['示例手册.md', '界面壳说明.md']);
  assert.equal(bySlot['message.card'].block, 'receipts');
  assert.equal(bySlot['message.card'].view.receipts[0].state, '回执已核验');
  assert.equal(bySlot['sidebar.item'].block, 'open');
  assert.equal(bySlot['task.panel'].block, 'progress');
  assert.equal(bySlot['settings.section'].block, 'privacy');

  host.revoke();
  assert.equal(clears, 2);
  bridge.close();
});

test('槽位宿主拒绝未登记入口与非法布局块', async () => {
  const bridge = createMockBridge({ delayMs: 0 });
  const state = bridge.getSlotState();
  assert.throws(() => registry(state.manifests, state.allowed.slice(1)), /未登记的界面入口/);

  const failures = [];
  let renders = 0;
  const host = createSlotHost({
    manifests: state.manifests,
    allowed: state.allowed,
    render() { renders += 1; },
    clear() {},
    failure(item) { failures.push(item.slot); },
    timeout: 200,
    start() {
      const worker = {
        postMessage(message) {
          queueMicrotask(() => {
            worker.onmessage?.({ data: { revision: message.revision, blocks: ['open'] } });
          });
        },
        terminate() {}
      };
      return worker;
    }
  });
  host.show(state);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(renders, 1);
  assert.equal(failures.length, 4);
  host.revoke();
  assert.match(slotsSource, /new Worker\(new URL\('\.\/plugin-slots\.worker\.js', import\.meta\.url\)/);
  bridge.close();
});