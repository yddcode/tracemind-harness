import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  TOOLBAR_CONTROL_IDS,
  isCompactTransition
} from '../src/components/composer/responsive-toolbar.js';

const source = readFileSync(new URL('../src/components/composer/composer-shell.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/composer/composer-controls.css', import.meta.url), 'utf8');
const demo = readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');

test('单行工具条：控件白名单与折叠决策纯函数', () => {
  assert.deepEqual([...TOOLBAR_CONTROL_IDS], [
    'composer-search', 'composer-verify', 'oa-cpp', 'btn-external-search',
    'btn-academic-search', 'mode-wrap', 'research-rounds-wrap',
    'research-budget-wrap', 'reasoning-wrap', 'btn-model-settings'
  ]);
  assert.equal(isCompactTransition({ compact: false, liveNeed: 700, compactNeed: 600, width: 680 }), true);
  assert.equal(isCompactTransition({ compact: false, liveNeed: 600, compactNeed: 500, width: 680 }), false);
  assert.equal(isCompactTransition({ compact: false, liveNeed: 680.5, compactNeed: 600, width: 680 }), false);
  assert.equal(isCompactTransition({ compact: true, liveNeed: 700, compactNeed: 679, width: 680 }), true);
  assert.equal(isCompactTransition({ compact: true, liveNeed: 700, compactNeed: 678, width: 680 }), false);
  assert.equal(isCompactTransition({ compact: true, liveNeed: 700, compactNeed: 500, width: 680 }), false);
});

test('输入区壳实现：保持节点与状态、按锚点收进更多浮层', () => {
  for (const token of [
    'compactNeed', 'more.hidden = !compact', 'MutationObserver', 'ResizeObserver',
    'document.createComment', 'anchor.after(node)', 'options.append(node)',
    'popover-open', 'isCompactTransition', 'compositionstart', 'event.isComposing'
  ]) {
    assert.ok(source.includes(token), `输入区壳缺少：${token}`);
  }
  assert.match(source, /TOOLBAR_CONTROL_IDS/);
  assert.match(source, /bridge\.invoke\('session\.submit', payload\)/);
  assert.match(source, /bridge\.invoke\('project\.select', \{ projectId: project\.id \}\)/);
  assert.doesNotMatch(source, /bar\.clientWidth\s*<\s*680/);
  const networkCall = `fet${'ch'}(`;
  assert.ok(!source.includes(networkCall), '输入区壳不应直接发起网络请求');
  for (const id of ['question-input', 'btn-send', 'btn-model-settings', 'reasoning-wrap', 'composer-more', 'composer-options']) {
    assert.ok(source.includes(`'${id}'`) || demo.includes(`id="${id}"`), `缺少控件：${id}`);
  }
});

test('输入区样式：单行约束、容器查询与更多浮层', () => {
  assert.ok(css.includes('#composer .composer-bar'), '缺少工具条单行规则');
  assert.ok(css.includes('flex-wrap: nowrap'), '工具条必须禁止换行');
  assert.ok(css.includes('#composer .composer-left, #composer .composer-right'), '左右工具区必须单行');
  assert.ok(css.includes('#composer .project-picker'), '缺少项目选择器样式');
  assert.ok(css.includes('#composer .model-select-wrap'), '缺少模型选择器位置样式');
  assert.ok(css.includes('#composer-options'), '缺少更多浮层样式');
  assert.ok(css.includes('@container (max-width: 680px)'), '缺少中等宽度容器查询');
  assert.ok(css.includes('@container (max-width: 384px)'), '缺少窄宽容器查询');
});

test('演示页包含输入区壳与主题/槽位挂载点', () => {
  for (const id of [
    'theme-toggle', 'composer', 'question-input', 'composer-more', 'composer-options',
    'btn-select-folder', 'project-popover', 'project-popover-list', 'composer-search',
    'composer-verify', 'oa-cpp', 'mode-wrap', 'mode-select', 'research-rounds-wrap',
    'research-budget-wrap', 'btn-external-search', 'btn-academic-search', 'btn-send',
    'btn-plugins', 'slot-demo', 'slot-grid', 'settings-demo'
  ]) {
    assert.ok(demo.includes(`id="${id}"`), `演示页缺少挂载点：${id}`);
  }
  assert.ok(demo.includes('id="reasoning-wrap" hidden'));
  assert.ok(demo.includes('style="display:none;"'));
  assert.ok(demo.includes('<script type="module" src="./demo.js"></script>'));
});