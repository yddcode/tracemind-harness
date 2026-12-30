export const THEME_STORAGE_KEY = 'tracemind-ui-theme';

export function resolveTheme({ stored, prefersDark }) {
  if (stored === 'light' || stored === 'dark') return stored;
  return prefersDark ? 'dark' : 'light';
}

export function createThemeController({
  root = document.documentElement,
  toggle = null,
  storage = globalThis.localStorage,
  matchMedia = globalThis.matchMedia
} = {}) {
  let stored = null;
  try {
    stored = storage?.getItem?.(THEME_STORAGE_KEY) ?? null;
  } catch {
    stored = null;
  }
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  let theme = resolveTheme({ stored, prefersDark: media?.matches ?? true });

  function apply() {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    if (toggle) {
      const next = theme === 'dark' ? '浅色' : '深色';
      toggle.setAttribute('aria-label', `切换到${next}主题`);
      toggle.setAttribute('title', `切换到${next}主题`);
      toggle.dataset.themeCurrent = theme;
    }
  }

  function setTheme(next, { persist = true } = {}) {
    if (next !== 'light' && next !== 'dark') return theme;
    theme = next;
    if (persist) {
      try {
        storage?.setItem?.(THEME_STORAGE_KEY, theme);
      } catch {
        // Storage may be disabled in embedded browsers; the in-memory theme still works.
      }
    }
    apply();
    return theme;
  }

  function onToggle() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  function onSystemChange(event) {
    if (!stored && !storage?.getItem?.(THEME_STORAGE_KEY)) {
      theme = event.matches ? 'dark' : 'light';
      apply();
    }
  }

  toggle?.addEventListener('click', onToggle);
  media?.addEventListener?.('change', onSystemChange);
  apply();

  return {
    getTheme: () => theme,
    setTheme,
    toggle: onToggle,
    destroy() {
      toggle?.removeEventListener('click', onToggle);
      media?.removeEventListener?.('change', onSystemChange);
    }
  };
}