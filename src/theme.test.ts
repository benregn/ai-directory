import { beforeEach, describe, expect, test } from 'vitest';
import {
  applyTheme,
  readThemePreference,
  storeThemePreference,
  subscribeSystemTheme,
  THEME_STORAGE_KEY,
} from './theme.ts';

/**
 * Theme module tests (issue #17). jsdom's matchMedia stub matches nothing,
 * so resolveSystemTheme is light unless a test installs its own stub — same
 * convention as the phone-path tests.
 */

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
});

describe('readThemePreference', () => {
  test('absence means system', () => {
    expect(readThemePreference()).toBe('system');
  });

  test('an invalid stored value means system', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'solarized');
    expect(readThemePreference()).toBe('system');
  });

  test('valid stored values round-trip', () => {
    for (const value of ['light', 'dark', 'system'] as const) {
      storeThemePreference(value);
      expect(readThemePreference()).toBe(value);
    }
  });
});

describe('applyTheme', () => {
  test('explicit modes write data-theme and color-scheme directly', () => {
    expect(applyTheme('light')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');

    expect(applyTheme('dark')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  test('system resolves through the media query — the stub matches nothing, so light', () => {
    expect(applyTheme('system')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  test('system resolves dark when the media query matches', () => {
    const original = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({
        matches: true,
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
    try {
      expect(applyTheme('system')).toBe('dark');
      expect(document.documentElement.dataset.theme).toBe('dark');
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('subscribeSystemTheme', () => {
  test('the listener fires on media change and unsubscribes', () => {
    const handlers = new Set<EventListenerOrEventListenerObject>();
    const original = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener(_type: string, handler: EventListenerOrEventListenerObject) {
          handlers.add(handler);
        },
        removeEventListener(_type: string, handler: EventListenerOrEventListenerObject) {
          handlers.delete(handler);
        },
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
    try {
      let fired = 0;
      const unsubscribe = subscribeSystemTheme(() => {
        fired += 1;
      });
      expect(handlers.size).toBe(1);
      handlers.forEach((handler) => {
        if (typeof handler === 'function') {
          handler(new Event('change'));
        }
      });
      expect(fired).toBe(1);
      unsubscribe();
      expect(handlers.size).toBe(0);
    } finally {
      window.matchMedia = original;
    }
  });
});
