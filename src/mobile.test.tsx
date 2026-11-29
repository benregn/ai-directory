import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import App from './App.tsx';

/**
 * Phone-path tests for the mobile pass (docs/mobile-adaptation-plan.md).
 * The phone breakpoint is matchMedia-driven, so these tests install a
 * stub that matches everything before rendering — the composition root's
 * usePhoneViewport then reports phone. jsdom has no layout and no real
 * Touch constructor, so swipe tests synthesize plain Events with a touches
 * payload: React's delegated handlers read touches off the native event,
 * which is all the gesture logic consumes.
 */

function phoneMatchMedia(query: string): MediaQueryList {
  return {
    matches: true,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  } as MediaQueryList;
}

function desktopMatchMedia(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  } as MediaQueryList;
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  window.matchMedia = phoneMatchMedia;
});

function refineButton(): HTMLElement {
  const button = document.querySelector<HTMLElement>('.cbar .cb-btn');
  if (!button) {
    throw new Error('no refine button in control bar');
  }
  return button;
}

function layerOf(): string | undefined {
  const state: unknown = window.history.state;
  if (typeof state === 'object' && state !== null && 'layer' in state) {
    const layer = (state as { layer?: unknown }).layer;
    return typeof layer === 'string' ? layer : undefined;
  }
  return undefined;
}

function rowsOf(container: HTMLElement): Array<HTMLElement> {
  return [...container.querySelectorAll<HTMLElement>('.mrow')];
}

function touchEvent(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touch = { clientX: x, clientY: y, identifier: 1 };
  Object.defineProperty(event, 'touches', {
    value: type === 'touchend' ? [] : [touch],
  });
  return event;
}

function swipe(row: HTMLElement, moves: Array<[number, number]>) {
  const [x0, y0] = moves[0] ?? [0, 0];
  fireEvent(row, touchEvent('touchstart', x0, y0));
  for (const [x, y] of moves.slice(1)) {
    fireEvent(row, touchEvent('touchmove', x, y));
  }
  const last = moves.at(-1) ?? [0, 0];
  fireEvent(row, touchEvent('touchend', last[0], last[1]));
}

function settle() {
  return act(async () => {
    await new Promise((r) => {
      setTimeout(r, 20);
    });
  });
}

describe('phone navigation state machine', () => {
  test('first render is the list: auto-select never auto-opens detail', async () => {
    const { container } = render(<App />);
    await settle();
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
    // but the selection contract still holds — the drawer has its record
    expect(document.querySelector('.drawer h2')?.textContent).toBeTruthy();
    expect(rowsOf(container).length).toBeGreaterThan(0);
  });

  test('tapping a row pushes detail full-screen; back returns with focus on the scan', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[2];
    const name = row.querySelector('.nname')?.textContent;
    fireEvent.click(row);
    await settle();
    expect(document.querySelector('.app')?.className).toContain('detail-open');
    expect(document.querySelector('.drawer h2')?.textContent).toBe(name);
    // the heading takes the navigation focus
    expect(document.activeElement?.tagName).toBe('H2');
    const back = document.querySelector<HTMLElement>('.dbk');
    expect(back).toBeTruthy();
    fireEvent.click(back!);
    await settle();
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
    // the scan's focus returns to the row it left on
    expect(document.activeElement?.className).toContain('mrow');
  });

  test('desktop never navigates: a click selects without opening anything', async () => {
    window.matchMedia = desktopMatchMedia;
    const { container } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(container)[2]);
    await settle();
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
    expect(document.querySelector('.dbk')).toBeNull();
  });

  test('the actions row drops Compare on phones but keeps it on desktop', async () => {
    const { container, unmount } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(container)[0]);
    await settle();
    const phoneActions = [
      ...document.querySelectorAll('.dactions button, .dactions a'),
    ].map((el) => el.textContent);
    expect(phoneActions).not.toContain('Compare');
    expect(phoneActions).toContain('Shortlist');
    unmount();
    window.matchMedia = desktopMatchMedia;
    const { container: desktopContainer } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(desktopContainer)[0]);
    await settle();
    const desktopActions = [
      ...document.querySelectorAll('.dactions button, .dactions a'),
    ].map((el) => el.textContent);
    expect(desktopActions).toContain('Compare');
  });
});

describe('refine screen draft-apply', () => {
  test('draft toggles never touch the scan; apply commits them', async () => {
    render(<App />);
    await settle();
    expect(document.querySelectorAll('.mrow').length).toBe(239);
    fireEvent.click(refineButton());
    await settle();
    // toggle the first category checkbox in the draft
    const firstCategory = document.querySelector<HTMLElement>(
      '.rail .facet [data-slot=checkbox]',
    );
    fireEvent.click(firstCategory!);
    await settle();
    // the scan behind is untouched — still 239 rows, no chips
    expect(document.querySelectorAll('.mrow').length).toBe(239);
    expect(document.querySelector('.cb-chips')).toBeNull();
    // the apply button counts the draft honestly (agent orchestration: 74)
    expect(document.querySelector('.rapply')?.textContent).toBe('Show 74 results');
    fireEvent.click(document.querySelector('.rapply')!);
    await settle();
    expect(document.querySelectorAll('.mrow').length).toBe(74);
    expect(document.querySelector('.cb-chips')).toBeTruthy();
  });

  test('back discards the session and reopening starts clean', async () => {
    render(<App />);
    await settle();
    fireEvent.click(refineButton());
    await settle();
    const firstCategory = document.querySelector<HTMLElement>(
      '.rail .facet [data-slot=checkbox]',
    );
    fireEvent.click(firstCategory!);
    await settle();
    fireEvent.click(document.querySelector('.rbk')!);
    await settle();
    expect(document.querySelectorAll('.mrow').length).toBe(239);
    expect(document.querySelector('.cb-chips')).toBeNull();
    // reopen — the discarded toggle must not reappear
    fireEvent.click(refineButton());
    await settle();
    const again = document.querySelector<HTMLElement>('.rail .facet [data-slot=checkbox]');
    expect(again?.getAttribute('aria-checked')).toBe('false');
  });
});

describe('phone scan surface', () => {
  test('the control bar replaces the parameter strip and opens the sort sheet', async () => {
    render(<App />);
    await settle();
    expect(document.querySelector('.cbar')).toBeTruthy();
    expect(document.querySelector('.strip')).toBeNull();
    const sortButton = document.querySelector<HTMLElement>('.cb-btn[aria-haspopup]')!;
    fireEvent.click(sortButton);
    await settle();
    const sheet = document.querySelector('.sortsheet');
    expect(sheet).toBeTruthy();
    const rows = [...(sheet?.querySelectorAll('.sortsheet-row') ?? [])].map((el) =>
      el.textContent?.replaceAll(/[↑↓]/g, ''),
    );
    expect(rows).toEqual(['#', 'Product', 'Category', 'License', 'Deployment', 'OSS', 'Stars']);
    fireEvent.click([...document.querySelectorAll('.sortsheet-row')].find((r) => r.textContent?.includes('Product'))!);
    await settle();
    expect(document.querySelector('.sortsheet')).toBeNull();
  });

  test('active parameters render as dismissible chips', async () => {
    render(<App />);
    await settle();
    fireEvent.click(refineButton());
    await settle();
    fireEvent.click(
      [...document.querySelectorAll('.rail .facet label')].find((l) =>
        l.textContent?.includes('MIT'),
      )!.querySelector('[data-slot=checkbox]')!,
    );
    fireEvent.click(document.querySelector('.rapply')!);
    await settle();
    const chips = document.querySelector('.cb-chips');
    expect(chips?.textContent).toContain('License:');
    expect(chips?.textContent).toContain('MIT');
    const chipClear = chips?.querySelector<HTMLElement>('.cb-chip-x');
    fireEvent.click(chipClear!);
    await settle();
    expect(document.querySelector('.cb-chips')).toBeNull();
    expect(document.querySelectorAll('.mrow').length).toBe(239);
  });

  test('the licensing ladder: open-source-without-license rows carry the literal OSS span', async () => {
    render(<App />);
    await settle();
    // multica is license-null + oss-true in the catalog
    const multica = rowsOf(document.body).find(
      (row) => row.querySelector('.nname')?.textContent === 'Multica',
    );
    expect(multica).toBeTruthy();
    const osslit = multica?.querySelector('.mfacts .lic .osslit');
    expect(osslit?.textContent).toBe('OSS');
    expect(multica?.querySelector('.mfacts .lic')?.className).toContain('hasoss');
    // a licensed row never carries it
    const opencode = rowsOf(document.body).find(
      (row) => row.querySelector('.nname')?.textContent === 'opencode',
    );
    expect(opencode?.querySelector('.mfacts .lic .osslit')).toBeNull();
  });
});

describe('swipe marking', () => {
  test('a horizontal drag past the commit threshold marks the row', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    expect(row.classList.contains('marked')).toBe(false);
    swipe(row, [
      [300, 100],
      [270, 100],
      [210, 100],
    ]);
    await settle();
    expect(row.classList.contains('marked')).toBe(true);
    expect(row.querySelector('.mtile')?.textContent).toBe('✓');
  });

  test('below the threshold nothing marks', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    swipe(row, [
      [300, 100],
      [260, 100],
    ]);
    await settle();
    expect(row.classList.contains('marked')).toBe(false);
  });

  test('vertical-dominant drags never mark — scrolling wins', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    swipe(row, [
      [300, 100],
      [295, 130],
      [250, 180],
    ]);
    await settle();
    expect(row.classList.contains('marked')).toBe(false);
  });

  test('a swipe suppresses the trailing click — detail stays closed', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    swipe(row, [
      [300, 100],
      [210, 100],
    ]);
    fireEvent.click(row);
    await settle();
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
  });

  test('the s key still marks on phones — the keyboard contract is additive', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    fireEvent.keyDown(row, { key: 's' });
    await settle();
    expect(row.classList.contains('marked')).toBe(true);
  });
});

describe('the moving row content', () => {
  test('the row surface travels with the finger, panel static beneath', async () => {
    const { container } = render(<App />);
    await settle();
    const row = rowsOf(container)[1];
    const body = row.querySelector<HTMLElement>('.mbody');
    expect(body).not.toBeNull();
    fireEvent(row, touchEvent('touchstart', 300, 100));
    fireEvent(row, touchEvent('touchmove', 250, 100));
    // mid-drag: the content itself has moved left by the drag distance —
    // owner feedback: the row must travel, not just the action sliding in
    expect(body?.style.transform).toBe('translateX(-50px)');
    fireEvent(row, touchEvent('touchend', 250, 100));
    await settle();
    // release below the commit distance snaps the surface back clean
    expect(body?.style.transform).toBe('');
  });
});

describe('phone navigation in the browser history', () => {
  test('opening detail pushes a layer entry; system back closes the view', async () => {
    const { container } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(container)[1]);
    await settle();
    expect(document.querySelector('.app')?.className).toContain('detail-open');
    expect(layerOf()).toBe('detail');
    // the phone back gesture / browser back button: the entry pops and the
    // popstate sync closes the pushed view
    await act(async () => {
      window.history.back();
      await new Promise((r) => {
        setTimeout(r, 20);
      });
    });
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
  });

  test('chaining inside detail does not stack more entries', async () => {
    const { container } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(container)[1]);
    await settle();
    const depthWithDetail = window.history.length;
    const compareButton = document.querySelector<HTMLElement>('.dsim button');
    if (compareButton) {
      fireEvent.click(compareButton);
      await settle();
    }
    expect(window.history.length).toBe(depthWithDetail);
  });

  test('the refine screen joins history the same way', async () => {
    render(<App />);
    await settle();
    fireEvent.click(refineButton());
    await settle();
    expect(document.querySelector('.app')?.className).toContain('filter-open');
    expect(layerOf()).toBe('refine');
    await act(async () => {
      window.history.back();
      await new Promise((r) => {
        setTimeout(r, 20);
      });
    });
    expect(document.querySelector('.app')?.className).not.toContain('filter-open');
  });

  test('the ‹ Index bar closes detail and backs the layer entry out', async () => {
    const { container } = render(<App />);
    await settle();
    fireEvent.click(rowsOf(container)[1]);
    await settle();
    expect(document.querySelector('.app')?.className).toContain('detail-open');
    const backButton = document.querySelector<HTMLElement>('.dbk');
    expect(backButton).not.toBeNull();
    fireEvent.click(backButton ?? document.body);
    await settle();
    expect(document.querySelector('.app')?.className).not.toContain('detail-open');
    // no ghost entry: the close consumed the push, so the topmost state
    // no longer names the detail layer
    await act(async () => {
      await new Promise((r) => {
        setTimeout(r, 20);
      });
    });
    expect(layerOf()).not.toBe('detail');
  });
});
