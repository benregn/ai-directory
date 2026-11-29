import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import App from './App.tsx';
import { THEME_STORAGE_KEY } from './theme.ts';

/**
 * Theme switcher integration tests (issue #17): the control lives in the
 * masthead at every width, the preference round-trips through localStorage
 * only (never the share URL), and system mode live-follows the OS while
 * explicit modes hold still. The controllable matchMedia stub captures
 * change listeners so tests can fire OS transitions by hand — unlike the
 * phone tests' stub it must distinguish the color-scheme query from the
 * width query, so it matches nothing by default.
 */

type ChangeHandler = EventListenerOrEventListenerObject;
let schemeHandlers: Set<ChangeHandler>;
let darkScheme: boolean;

function installMediaStub() {
  schemeHandlers = new Set();
  darkScheme = false;
  window.matchMedia = (query: string) => {
    const isScheme = query.includes('prefers-color-scheme');
    const list = {
      get matches() {
        return isScheme ? darkScheme : false;
      },
      media: query,
      onchange: null,
      addEventListener(_type: string, handler: EventListenerOrEventListenerObject) {
        if (isScheme) {
          schemeHandlers.add(handler);
        }
      },
      removeEventListener(_type: string, handler: EventListenerOrEventListenerObject) {
        schemeHandlers.delete(handler);
      },
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    } as MediaQueryList;
    return list;
  };
}

function fireSchemeChange(dark: boolean) {
  darkScheme = dark;
  act(() => {
    schemeHandlers.forEach((handler) => {
      if (typeof handler === 'function') {
        handler(new Event('change'));
      }
    });
  });
}

function switcherRadios(): Array<HTMLElement> {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="segmented-control-item"]')];
}

function checkedLabel(): string | null {
  return document
    .querySelector('[data-slot="segmented-control-item"][data-checked]')
    ?.getAttribute('aria-label') ?? null;
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = '';
  installMediaStub();
});

describe('theme switcher', () => {
  test('renders in the masthead as a named radio group, system checked by default', () => {
    render(<App />);
    const group = document.querySelector('.masthead [role="radiogroup"]');
    expect(group?.getAttribute('aria-label')).toBe('Theme');
    const labels = switcherRadios().map((item) => item.getAttribute('aria-label'));
    expect(labels).toEqual(['Light theme', 'Dark theme', 'System theme']);
    expect(checkedLabel()).toBe('System theme');
    // every segment carries a visible tooltip title as well as its accessible name
    for (const item of switcherRadios()) {
      expect(item.title).not.toBe('');
    }
  });

  test('clicking a segment applies the theme and writes only localStorage, never the URL', () => {
    render(<App />);
    const dark = switcherRadios().find((item) => item.getAttribute('aria-label') === 'Dark theme');
    act(() => {
      dark?.click();
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(checkedLabel()).toBe('Dark theme');
    // the deliberate break from the #6 pattern: the share URL carries no theme
    expect(window.location.search).not.toContain('theme');
  });

  test('system mode live-follows the OS without a reload', () => {
    render(<App />);
    // default preference is system; start light, then flip the OS dark
    expect(document.documentElement.dataset.theme).toBe('light');
    fireSchemeChange(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireSchemeChange(false);
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  test('an explicit preference ignores OS transitions and unsubscribes the listener', () => {
    render(<App />);
    const dark = switcherRadios().find((item) => item.getAttribute('aria-label') === 'Dark theme');
    act(() => {
      dark?.click();
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    // the listener is system-only: once explicit, nothing is subscribed
    expect(schemeHandlers.size).toBe(0);
    fireSchemeChange(false);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  test('returning to system re-subscribes and follows again', () => {
    render(<App />);
    const light = switcherRadios().find((item) => item.getAttribute('aria-label') === 'Light theme');
    const system = switcherRadios().find(
      (item) => item.getAttribute('aria-label') === 'System theme',
    );
    act(() => {
      light?.click();
    });
    expect(schemeHandlers.size).toBe(0);
    act(() => {
      system?.click();
    });
    expect(schemeHandlers.size).toBe(1);
    fireSchemeChange(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  test('a stored explicit preference restores on mount', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(checkedLabel()).toBe('Dark theme');
  });
});
