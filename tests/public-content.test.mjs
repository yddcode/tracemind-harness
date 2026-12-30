import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { scanContent } from '../scripts/check-content.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('公开内容扫描零阻断项', async () => {
  const result = await scanContent({ root: ROOT });
  assert.deepEqual(result.issues, [], JSON.stringify(result.issues, null, 2));
  assert.ok(result.files >= 25, `files=${result.files}`);
  assert.deepEqual(result.warnings, []);
});

test('许可证、品牌与依赖声明一致', () => {
  const license = readFileSync(resolve(ROOT, 'LICENSE'), 'utf8');
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 yddcs/);

  const branding = readFileSync(resolve(ROOT, 'BRANDING.md'), 'utf8');
  for (const term of ['MIT', '商业', '书面授权', '不包含在 MIT 许可', '独立品牌', '非官方']) {
    assert.ok(branding.includes(term), `BRANDING.md 缺少：${term}`);
  }

  const rootPkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const sdkPkg = JSON.parse(readFileSync(resolve(ROOT, 'packages/plugin-sdk/package.json'), 'utf8'));
  assert.equal(rootPkg.license, 'MIT');
  assert.equal(sdkPkg.license, 'MIT');
  assert.equal(rootPkg.private, undefined);
  assert.equal(sdkPkg.private, undefined);
  assert.equal(rootPkg.dependencies, undefined);
  assert.equal(rootPkg.devDependencies, undefined);
  assert.equal(sdkPkg.dependencies, undefined);

  const sdkReadme = readFileSync(resolve(ROOT, 'packages/plugin-sdk/README.md'), 'utf8');
  assert.match(sdkReadme, /MIT License/);
  assert.ok(sdkReadme.includes('zero-runtime-dependency'));
});

test('演示页引用的静态资源全部存在，样式不加载外部资源', () => {
  const demoDir = resolve(ROOT, 'demo');
  const html = readFileSync(resolve(demoDir, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]);
  for (const ref of refs) {
    if (ref.startsWith('data:') || ref.startsWith('#') || /^https?:/.test(ref)) continue;
    assert.ok(existsSync(resolve(demoDir, ref)), `演示资源不存在：${ref}`);
  }
  assert.ok(refs.includes('../src/theme/style.css'));
  assert.ok(refs.includes('../src/theme/theme-light.css'));
  assert.ok(refs.includes('../src/theme/appearance.css'));
  assert.ok(refs.includes('../src/components/model-picker/model-picker.css'));
  assert.ok(refs.includes('../src/components/composer/composer-controls.css'));
  assert.ok(refs.includes('../src/components/plugin-manager/plugin-manager.css'));
  assert.ok(refs.includes('../src/slots/plugin-slots.css'));
  assert.ok(refs.includes('./demo.js'));

  for (const css of [
    'src/theme/style.css', 'src/theme/theme-light.css', 'src/theme/appearance.css',
    'src/components/model-picker/model-picker.css', 'src/components/composer/composer-controls.css',
    'src/components/plugin-manager/plugin-manager.css', 'src/slots/plugin-slots.css', 'demo/demo.css'
  ]) {
    const text = readFileSync(resolve(ROOT, css), 'utf8');
    assert.doesNotMatch(text, /@import\b/i, `${css} 不应引入外部样式`);
    assert.doesNotMatch(text, /url\(\s*['"]?https?:/i, `${css} 不应加载外部资源`);
  }
});

test('插件 SDK 清理内部引用且示例可运行', async () => {
  const hostModule = await import('../packages/plugin-sdk/index.mjs');
  const plugin = await import('../packages/plugin-sdk/examples/readonly-knowledge/plugin.mjs');
  const host = hostModule.createPluginHost();
  host.register(plugin.createReadonlyKnowledgePlugin());
  const task = host.createTask({
    goal: '合成检索',
    mode: 'readonly',
    permissions: ['project.read'],
    scope: { sources: [{ sourceId: 's1', relativePath: 'manual.md', version: 'v1', title: '合成手册', locator: 'L1' }] }
  });
  const result = await task.invoke('example_search_sources', { query: '合成' });
  assert.equal(result.matches.length, 1);
  const finished = task.finish();
  assert.deepEqual(finished.events.map(event => event.type),
    ['plan', 'tool_call', 'approval', 'tool_result', 'verification', 'verification', 'status']);
  for (const event of finished.events) hostModule.validateAgentEvent(event);

  const sdkTestSource = readFileSync(resolve(ROOT, 'packages/plugin-sdk/test/plugin-sdk.test.mjs'), 'utf8');
  assert.ok(!sdkTestSource.includes('KERNEL_DEPS'));
  assert.ok(!sdkTestSource.includes('agent-kernel'));
});