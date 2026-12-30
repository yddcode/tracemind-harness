#!/usr/bin/env node
import { lstat, readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const TEXT_EXTENSIONS = new Set([
  '.md', '.txt', '.js', '.mjs', '.css', '.html', '.json', '.yml', '.yaml', '.cjs', '.ts'
]);

const SKIP_DIRS = new Set(['.git', 'node_modules', 'coverage', 'dist', '.cache']);

const CRITICAL_RULES = [
  { id: 'windows-absolute-path', pattern: /\b[A-Za-z]:\\[A-Za-z0-9_.-]{2,}(?:\\[^\s"'`)]+)?/ },
  { id: 'unix-absolute-user-path', pattern: /\/(?:Users|home)\/[A-Za-z0-9._-]+\// },
  { id: 'unc-path', pattern: /\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9.$_-]+/ },
  { id: 'internal-task-id', pattern: /\bB\d{3}\b/ },
  { id: 'competitor-name', pattern: /\b(?:WorkBuddy|OpenCode|OpenAgent|FreeLLM|AtomGit)\b/i },
  { id: 'non-open-license', pattern: /\bUNLICENSED\b|"private"\s*:\s*true/ },
  { id: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'github-token', pattern: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{12,}\b/ },
  { id: 'openai-style-secret', pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/ },
  { id: 'cloud-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'private-network-ip', pattern: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/ },
  { id: 'proprietary-company-term', pattern: /公司内网|内部资料仅|仅供内部使用/ }
];

const REQUIRED_FILES = [
  'LICENSE',
  'README.md',
  'BRANDING.md',
  'NOTICE',
  'CONTRIBUTING.md',
  'package.json',
  'packages/plugin-sdk/package.json',
  'src/theme/style.css',
  'src/theme/theme-light.css',
  'src/theme/appearance.css',
  'src/components/model-picker/model-picker.js',
  'src/components/model-picker/model-picker.css',
  'src/components/composer/composer-shell.js',
  'src/components/composer/composer-controls.css',
  'src/components/plugin-manager/plugin-manager.js',
  'src/components/plugin-manager/plugin-manager.css',
  'src/components/plugin-manager/plugin-data.js',
  'src/plugins/plugin-registry.js',
  'src/slots/plugin-slots.js',
  'src/slots/plugin-slots.worker.js',
  'src/slots/plugin-slots.css',
  'src/bridge/host-bridge.js',
  'src/bridge/mock-bridge.js',
  'demo/index.html',
  'demo/demo.js',
  'scripts/serve.mjs',
  'scripts/check-content.mjs'
];

function looksBinary(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
  return sample.includes(0);
}

async function walk(root, dir = root, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    const info = await lstat(full);
    if (info.isDirectory()) {
      await walk(root, full, out);
    } else if (info.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function relativeImportIssues(relPath, text) {
  const issues = [];
  const patterns = [
    /(?:from|import)\s+['"]([^'"]+)['"]/g,
    /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g
  ];
  const dir = resolve(relPath, '..');
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text))) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const targetPath = resolve(dir, spec);
      const absolute = targetPath;
      issues.push({ spec, absolute });
    }
  }
  return issues;
}

export async function scanContent({ root = REPO_ROOT } = {}) {
  const base = resolve(root);
  const files = await walk(base);
  const relFiles = files.map(file => relative(base, file).split(sep).join('/')).sort();
  const relSet = new Set(relFiles);
  const issues = [];
  const warnings = [];

  for (const required of REQUIRED_FILES) {
    if (!relSet.has(required)) issues.push({ file: required, rule: 'missing-required-file', message: '缺少必需文件' });
  }

  for (const rel of relFiles) {
    const full = join(base, rel);
    const buffer = await readFile(full);
    if (looksBinary(buffer)) continue;
    if (!TEXT_EXTENSIONS.has(extname(rel).toLowerCase())) continue;
    const text = buffer.toString('utf8');

    if (rel === 'scripts/check-content.mjs') continue;

    for (const rule of CRITICAL_RULES) {
      const globalPattern = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`);
      let match;
      while ((match = globalPattern.exec(text))) {
        const before = text.slice(0, match.index);
        const line = before.split('\n').length;
        issues.push({
          file: rel,
          line,
          rule: rule.id,
          message: match[0].slice(0, 80)
        });
      }
    }

    if (/\.(?:mjs|js)$/.test(rel) && rel.startsWith('src/')) {
      for (const { spec, absolute } of relativeImportIssues(full, text)) {
        if (!relSet.has(relative(base, absolute).split(sep).join('/'))) {
          // Only flag source-local imports (tests import fixtures via relative paths too).
          issues.push({
            file: rel,
            rule: 'unresolved-relative-import',
            message: `${spec} -> ${relative(base, absolute).split(sep).join('/')}`
          });
        }
      }
    }

    if (/\.(?:js|mjs|html)$/.test(rel) && /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket\s*\(/.test(text)) {
      warnings.push({
        file: rel,
        rule: 'network-api-in-public-ui',
        message: '公开界面不应直接发起网络请求；如需宿主能力，请经 HostBridge 动作。'
      });
    }
  }

  const license = relSet.has('LICENSE') ? await readFile(join(base, 'LICENSE'), 'utf8') : '';
  if (!/MIT License/.test(license)) {
    issues.push({ file: 'LICENSE', rule: 'license-not-mit', message: 'LICENSE 必须是 MIT License' });
  }

  for (const pkgRel of ['package.json', 'packages/plugin-sdk/package.json']) {
    if (!relSet.has(pkgRel)) continue;
    try {
      const pkg = JSON.parse(await readFile(join(base, pkgRel), 'utf8'));
      if (pkg.license !== 'MIT') issues.push({ file: pkgRel, rule: 'package-license-not-mit', message: `license=${pkg.license}` });
      if (pkg.private === true) issues.push({ file: pkgRel, rule: 'package-private-flag', message: '公开仓库 package 不应标记 private:true' });
    } catch (error) {
      issues.push({ file: pkgRel, rule: 'invalid-package-json', message: error.message });
    }
  }

  const branding = relSet.has('BRANDING.md') ? await readFile(join(base, 'BRANDING.md'), 'utf8') : '';
  for (const keyword of ['商业', '书面', 'MIT']) {
    if (!branding.includes(keyword)) {
      issues.push({ file: 'BRANDING.md', rule: 'branding-policy-incomplete', message: `品牌政策缺少关键词：${keyword}` });
    }
  }

  return { files: relFiles.length, issues, warnings };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await scanContent();
  if (result.issues.length) {
    console.error(`Public content scan failed: ${result.issues.length} issue(s) across ${result.files} files`);
    for (const issue of result.issues.slice(0, 50)) {
      console.error(`- ${issue.file}${issue.line ? `:${issue.line}` : ''} [${issue.rule}] ${issue.message}`);
    }
    process.exitCode = 1;
  } else {
    console.log(`Public content scan passed: ${result.files} files, 0 blocking issues.`);
  }
  if (result.warnings.length) {
    console.warn(`Warnings: ${result.warnings.length}`);
    for (const warning of result.warnings) {
      console.warn(`- ${warning.file} [${warning.rule}] ${warning.message}`);
    }
  }
}