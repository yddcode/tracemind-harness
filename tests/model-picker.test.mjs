import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
  statusOf,
  typeOf
} from '../src/components/model-picker/model-data.js';

const source = readFileSync(new URL('../src/components/model-picker/model-picker.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/model-picker/model-picker.css', import.meta.url), 'utf8');
const light = readFileSync(new URL('../src/theme/theme-light.css', import.meta.url), 'utf8');
const demo = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');

test('模型纯逻辑：倍率、上下文窗口、分组与提供方标签', () => {
  assert.equal(formatRate(0), '免费');
  assert.equal(formatRate(0.25), '×0.25');
  assert.equal(formatRate(0.256), '×0.26');
  assert.equal(formatRate(null), '未标注');
  assert.equal(formatRate(undefined), '未标注');
  assert.equal(formatRate(Number.NaN), '未标注');

  assert.equal(formatContext(131072), '131,072 tokens（约 131K）');
  assert.equal(formatContext(500), '500 tokens');
  assert.equal(formatContext(null), '未提供');
  assert.equal(formatContext(0), '未提供');

  assert.equal(providerLabel('local-engine'), '本机引擎');
  assert.equal(providerLabel('gateway'), '模型网关');
  assert.equal(providerLabel('custom-vendor'), '自定义模型');

  const models = [
    { id: 'a', provider: 'builtin', group: '本机', label: 'A' },
    { id: 'b', provider: 'cloud', label: 'B' },
    { id: 'c', provider: 'local-engine', group: '本机', label: 'C' }
  ];
  const groups = groupModels(models);
  assert.deepEqual(groups.map(group => group.name), ['本机', '云端服务']);
  assert.deepEqual(groups[0].models.map(model => model.id), ['a', 'c']);
  assert.deepEqual(groups[1].models.map(model => model.id), ['b']);

  assert.equal(iconClassOf({ provider: 'local-engine' }), 'mp-engine');
  assert.equal(iconClassOf({ provider: 'gateway' }), 'mp-gateway');
  assert.equal(iconClassOf({ provider: 'builtin' }), 'mp-super');
  assert.equal(iconClassOf({ provider: 'auto' }), 'mp-auto');
  assert.equal(iconClassOf({ provider: 'cloud' }), 'mp-cloud');
  assert.equal(typeOf({ provider: 'gateway' }), 'gateway');
  assert.equal(captionOf({ provider: 'local-engine', caption: '示例引擎' }), '本机引擎 · 示例引擎');
});

test('模型纯逻辑：标签、状态与思考档位', () => {
  const free = { id: 'free', rate: 0, online: true, needsReview: false };
  assert.deepEqual(badgesOf(free), [{ text: '免费', tone: 'free' }]);
  assert.deepEqual(statusOf(free), { label: '可用', tone: 'good' });

  const review = { id: 'review', rate: 0.25, promo: '演示', needsReview: true, online: true };
  const badges = badgesOf(review);
  assert.ok(badges.some(badge => badge.text === '按需确认' && badge.tone === 'warn'));
  assert.ok(badges.some(badge => badge.text === '演示' && badge.tone === 'new'));
  assert.ok(badges.some(badge => badge.text === '×0.25' && badge.tone === 'rate'));
  assert.deepEqual(statusOf(review), { label: '需按需确认', tone: 'warn' });

  const offline = { id: 'offline', rate: 0.1, needsReview: true, online: false };
  assert.ok(badgesOf(offline).some(badge => badge.text === '未连接' && badge.tone === 'warn'));
  assert.deepEqual(statusOf(offline), { label: '未连接', tone: 'muted' });

  const efforts = [{ id: 'low', label: '快速' }, { id: 'medium', label: '标准' }, { id: 'high', label: '深度' }];
  assert.equal(currentReasoning(efforts, 'medium').label, '标准');
  assert.equal(currentReasoning(efforts, 'missing').label, '快速');
  assert.equal(nextReasoning(efforts, 'low').id, 'medium');
  assert.equal(nextReasoning(efforts, 'high').id, 'low');
  assert.equal(nextReasoning([], 'low'), null);

  const snapshot = { models: [{ id: 'm1' }, { id: 'm2' }], selectedModel: 'm2' };
  assert.equal(selectedModelOf(snapshot).id, 'm2');
  assert.equal(selectedModelOf({ ...snapshot, selectedModel: 'nope' }).id, 'm1');
  assert.equal(selectedModelOf({ models: [] }), null);
});

test('模型选择器结构与关键交互存在于源码', () => {
  for (const token of [
    'mp-shell', 'mp-detail', 'mp-detail-desc', 'mp-tags', 'mp-tag-free',
    'mp-refresh', 'mp-settings', 'formatRate(model.rate)', 'mp-detail-action',
    'select.value', "dispatchEvent(new Event('change'", 'onPickerKeydown', ':popover-open'
  ]) {
    assert.ok(source.includes(token), `模型选择器缺少：${token}`);
  }
  for (const label of ['消耗速度', '可用状态', '思考强度', '上下文窗口', '配置自定义模型']) {
    assert.ok(source.includes(label), `模型选择器缺少文案：${label}`);
  }
  assert.match(source, /createModelPicker/);
  assert.match(source, /onNotice/);
  assert.match(source, /nextReasoning\(snapshot\.reasoningEfforts, snapshot\.reasoningEffort\)/);
  assert.match(source, /bridge\.invoke\('model\.select', \{ modelId \}\)/);
  assert.match(source, /bridge\.invoke\('reasoning\.select', \{ effortId \}\)/);
  assert.doesNotMatch(source, /问迹|tracemindDesktop|openLlmSettings/);
});

test('模型选择器样式覆盖深浅主题与窄屏降级', () => {
  assert.match(css, /\.mp-detail\b/);
  assert.match(css, /\.mp-custom-model\b/);
  assert.match(css, /\.mp-detail-row\b/);
  assert.match(css, /\.mp-tag-free\b/);
  assert.match(css, /max-width:\s*640px/);
  assert.match(css, /var\(--panel/);
  assert.match(css, /#reasoning-wrap\s*\{\s*display:\s*none\s*!important/);
  assert.match(css, /\.mp-detail-action\b/);
  assert.match(light, /html\[data-theme="light"\] \.mp-detail/);
  assert.match(light, /html\[data-theme="light"\] #model-picker/);
  assert.ok(demo.includes('id="model-picker-trigger"'));
  assert.ok(demo.includes('id="model-picker"'));
  assert.ok(demo.includes('id="reasoning-wrap" hidden'));
});