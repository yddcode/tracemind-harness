export const PROVIDER_LABELS = Object.freeze({
  auto: '自动调度',
  builtin: '内置规则',
  local: '模型网关',
  gateway: '模型网关',
  'local-engine': '本机引擎',
  cloud: '云端服务'
});

export function providerLabel(provider) {
  return PROVIDER_LABELS[provider] || '自定义模型';
}

export function typeOf(model) {
  const provider = model?.provider;
  if (provider === 'auto') return 'auto';
  if (provider === 'builtin') return 'super';
  if (provider === 'gateway' || provider === 'local') return 'gateway';
  if (provider === 'local-engine') return 'engine';
  return 'cloud';
}

export function iconClassOf(model) {
  return `mp-${typeOf(model)}`;
}

export function formatRate(rate) {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return '未标注';
  if (rate === 0) return '免费';
  return `×${String(Number(rate.toFixed(2)))}`;
}

export function formatContext(contextLength) {
  if (!Number.isInteger(contextLength) || contextLength <= 0) return '未提供';
  if (contextLength >= 1000) {
    const kilo = Math.round(contextLength / 1000);
    return `${contextLength.toLocaleString('en-US')} tokens（约 ${kilo}K）`;
  }
  return `${contextLength} tokens`;
}

export function groupModels(models) {
  const groups = new Map();
  for (const model of models || []) {
    const name = model.group || providerLabel(model.provider);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(model);
  }
  return [...groups].map(([name, items]) => ({ name, models: items }));
}

export function badgesOf(model) {
  const badges = [];
  if (model.rate === 0) badges.push({ text: '免费', tone: 'free' });
  else if (Number.isFinite(model.rate)) badges.push({ text: formatRate(model.rate), tone: 'rate' });
  if (model.promo) badges.push({ text: model.promo, tone: 'new' });
  if (model.needsReview) badges.push({ text: '按需确认', tone: 'warn' });
  if (model.online === false) badges.push({ text: '未连接', tone: 'warn' });
  return badges;
}

export function statusOf(model) {
  if (model.online === false) return { label: '未连接', tone: 'muted' };
  if (model.needsReview) return { label: '需按需确认', tone: 'warn' };
  return { label: '可用', tone: 'good' };
}

export function captionOf(model) {
  return [providerLabel(model.provider), model.caption].filter(Boolean).join(' · ');
}

export function currentReasoning(efforts, id) {
  return (efforts || []).find(effort => effort.id === id) || efforts?.[0] || null;
}

export function nextReasoning(efforts, id) {
  const list = efforts || [];
  if (!list.length) return null;
  const index = list.findIndex(effort => effort.id === id);
  return list[(index + 1 + list.length) % list.length];
}

export function selectedModelOf(snapshot) {
  const models = snapshot?.models || [];
  return models.find(model => model.id === snapshot?.selectedModel) || models[0] || null;
}