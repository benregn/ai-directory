/**
 * Theme preference — light/dark/system — a personal device setting, not
 * viewer state: it deliberately does not join the #6 share URL. Storage is
 * the one `factory-index:theme:v1` localStorage key — namespaced like the
 * viewer key because GitHub Pages storage is per-origin and sibling projects
 * share it; absence or an invalid value means system. The inline boot script
 * in index.html duplicates the read+resolve so first paint never flashes the
 * wrong theme — keep the two in sync.
 *
 * The module is framework-free; the composition root holds the preference
 * as plain React state and wires the system listener through useEffect.
 */
export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'factory-index:theme:v1';

const MEDIA = '(prefers-color-scheme: dark)';

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {
    // storage can be forbidden (sandboxed embeddings) — system is the honest default
  }
  return 'system';
}

export function storeThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // a preference that can't persist still applies for the session
  }
}

export function resolveSystemTheme(): ResolvedTheme {
  try {
    return window.matchMedia(MEDIA).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Writes the resolved theme onto <html>: data-theme keys the token layer,
    color-scheme flips ui-sdk internals and native scrollbars. */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = preference === 'system' ? resolveSystemTheme() : preference;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  return resolved;
}

/** The system-mode live listener: fires when the OS scheme changes. The
    caller subscribes only while the preference is system — explicit modes
    don't follow the OS. Returns the unsubscribe. */
export function subscribeSystemTheme(onChange: () => void): () => void {
  try {
    const media = window.matchMedia(MEDIA);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  } catch {
    return () => {};
  }
}
