import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  TouchEvent as ReactTouchEvent,
} from 'react';
import type { MatrixRowView, SortColumn, SortDirection } from '../matrix-model.ts';
import { SORT_COLUMN_LABELS, sortRows } from '../matrix-model.ts';
import './SpecMatrix.css';

/**
 * Spec matrix: all 239 rows plain-rendered in one scroll — owner decision,
 * no virtualization: 239 rows is a few thousand DOM nodes, which browsers
 * render trivially, and every defect the review rounds caught was
 * virtualization-induced complexity. The behavioral contract is unchanged:
 * 27px rows, seven sortable columns, click/keyboard selection, roving tab
 * stop — all of it trivially implementable because every row is always in
 * the DOM: focus() scrolls a row into view on its own, and scroll-margin-top
 * on the rows keeps them clear of the sticky header, no machinery needed.
 *
 * Density deviates from the mock deliberately (issue #3: 26–28px rows, not
 * the mock's 48px): the row furniture is the mock's — index, tile, name,
 * summary, category, license, deployment, oss, stars — compressed to a
 * single truncated line per row. The tile shrinks 24px → 16px and the
 * two-line name/summary stack becomes one line; nothing else is dropped.
 *
 * Issue #5 changes the selection contract: selection is the viewer's single
 * cursor, lifted to the composition root (the drawer inspects it). Clicking
 * selects — never deselects, because the always-present drawer has no
 * nothing-selected state in the mock — and arrow/page keys move focus and
 * selection together, the master-detail register the mock implies (it has
 * no focused-but-unselected visual state). The first row of the current
 * view auto-selects when nothing is selected, so the drawer is never empty.
 *
 * Rows arrive filtered from the composition root's pipeline (issue #4):
 * the matrix never filters internally — it sorts what it receives, renders
 * it, and owns the roving focus keyed by row id. Issue #6 hide-shortlisted
 * reaches the matrix the same way: already-hidden rows simply never arrive.
 *
 * Issue #6 row marking: `s` on a focused row toggles its shortlist
 * membership — the register-true affordance for a keyboard-first scan,
 * documented in the implementation report (the mock shows no row-level
 * marking control; a per-row button would be 239 pieces of permanent
 * chrome for an action the drawer already offers the mouse). A marked row
 * shows it in the tile: blue with a ✓ in place of the initial — palette
 * color plus a non-color glyph, no width cost. When hide-shortlisted is
 * active the row vanishes under the cursor, and the scan must not break:
 * focus and selection move deliberately to the next visible row (the last
 * row's fallback is the previous), exactly as an arrow press would — and
 * because rows are fixed-height, the row below slides into the vanished
 * row's exact screen position at a constant scrollTop, so the scroll
 * reset a new scan would get is suppressed for this mutation. When nothing
 * visible remains, focus lands on the rail's hide control — the one
 * control that reverses the situation — never on <body>.
 *
 * The mobile pass (docs/mobile-adaptation-plan.md) layers onto the same
 * DOM — the transformation to cards is CSS on these same cells:
 *
 * - Sort state is a prop now: it was lifted to the composition root so the
 *   phone control bar's sort sheet and these headers share one model.
 * - `cat/lic/dep` sit inside `.mfacts`, a wrapper that is display:contents
 *   on desktop (no visual effect) and the concatenated fact line on phones.
 *   The licensing slot carries the mobile ladder: rows that are open source
 *   without a license id render an `.osslit` span — literal OSS — that
 *   desktop CSS hides and phone CSS reveals in place of the absence dash.
 * - pressRow is activation, distinct from selection: clicking/Enter calls
 *   onActivateRow, which on phones also pushes detail. Arrows still only
 *   move the cursor. The callbacks share the composition root's selection.
 * - Row touch swipe is the phone's marking gesture (owner decision — the
 *   keyboard's `s` successor): a horizontal drag past the commit threshold
 *   toggles the row's mark. Vertical scrolling always wins; the panel is
 *   pure feedback, the gesture is the whole control.
 */
const ROW_H = 27;
const HEAD_H = 30;

/** Swipe geometry: the reveal panel's width and the drag distance that
    commits the mark on release. */
const SWIPE_W = 96;
const SWIPE_COMMIT = 64;

interface HeaderSpec {
  column: SortColumn;
  label: string;
  right?: boolean;
}

const HEADERS: Array<HeaderSpec> = [
  { column: 'idx', label: SORT_COLUMN_LABELS.idx },
  { column: 'name', label: SORT_COLUMN_LABELS.name },
  { column: 'cat', label: SORT_COLUMN_LABELS.cat },
  { column: 'lic', label: SORT_COLUMN_LABELS.lic },
  { column: 'dep', label: SORT_COLUMN_LABELS.dep },
  { column: 'oss', label: SORT_COLUMN_LABELS.oss },
  { column: 'star', label: SORT_COLUMN_LABELS.star, right: true },
];

function Fact({ value, className }: { value: string | null; className: string }) {
  return (
    <div className={value === null ? `${className} dim` : className} role="gridcell">
      <span className="fv">{value ?? '—'}</span>
    </div>
  );
}

/**
 * The licensing slot, extended for the phone fact line (owner decision,
 * plan §3.3): desktop sees no change — `licenseLabel ?? '—'` exactly as
 * before, the literal-OSS span hidden. Phone CSS reveals the span for rows
 * that are open source without a license id, where a bare `—` would erase
 * the only positive open-source signal the scan carries. The `.hasoss`
 * class lets the phone stylesheet hide the dash without :has().
 */
function LicenseFact({ row }: { row: MatrixRowView }) {
  const ossAlone = row.licenseLabel === null && row.ossYes;
  const className = `lic${row.licenseLabel === null ? ' dim' : ''}${ossAlone ? ' hasoss' : ''}`;
  return (
    <div className={className} role="gridcell">
      <span className="fv">{row.licenseLabel ?? '—'}</span>
      {ossAlone && <span className="osslit">OSS</span>}
    </div>
  );
}

function Row({
  row,
  index,
  selected,
  marked,
  tabStop,
  onPress,
  onKey,
  onFocus,
  onSwipeMark,
  rowRef,
}: {
  row: MatrixRowView;
  index: number;
  selected: boolean;
  marked: boolean;
  tabStop: boolean;
  onPress: (index: number) => void;
  onKey: (event: ReactKeyboardEvent, index: number) => void;
  onFocus: (id: string) => void;
  onSwipeMark: (index: number) => void;
  rowRef: (id: string, el: HTMLElement | null) => void;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    x0: number;
    y0: number;
    mode: 'scroll' | 'swipe' | null;
    reveal: number;
  } | null>(null);
  const suppressClick = useRef(false);

  // The swipe is the whole control: the panel is feedback, release past the
  // commit distance is the mark. Vertical scrolling always wins — the 8px
  // slop decides direction once, and a gesture that went vertical is dead.
  function touchStart(event: ReactTouchEvent) {
    const touch = event.touches[0];
    if (touch) {
      gesture.current = { x0: touch.clientX, y0: touch.clientY, mode: null, reveal: 0 };
    }
  }

  function touchMove(event: ReactTouchEvent) {
    const state = gesture.current;
    const touch = event.touches[0];
    if (!state || !touch || state.mode === 'scroll') {
      return;
    }
    const dx = touch.clientX - state.x0;
    const dy = touch.clientY - state.y0;
    if (state.mode === null) {
      if (Math.abs(dy) > 8) {
        state.mode = 'scroll';
        return;
      }
      if (Math.abs(dx) > 8) {
        state.mode = 'swipe';
        if (bodyRef.current) {
          bodyRef.current.style.transition = 'none';
        }
      }
    }
    if (state.mode === 'swipe' && bodyRef.current) {
      state.reveal = Math.max(0, Math.min(SWIPE_W, -dx));
      bodyRef.current.style.transform = `translateX(${-state.reveal}px)`;
    }
  }

  function touchEnd() {
    const state = gesture.current;
    gesture.current = null;
    if (!state || state.mode !== 'swipe') {
      return;
    }
    suppressClick.current = true;
    const body = bodyRef.current;
    if (body) {
      body.style.transition = '';
      body.style.transform = '';
    }
    if (state.reveal >= SWIPE_COMMIT) {
      onSwipeMark(index);
    }
  }

  return (
    <div
      className={`mrow${selected ? ' sel' : ''}${marked ? ' marked' : ''}`}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      aria-description={marked ? 'shortlisted' : undefined}
      tabIndex={tabStop ? 0 : -1}
      ref={(el) => rowRef(row.id, el)}
      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false;
          return;
        }
        onPress(index);
      }}
      onKeyDown={(event) => onKey(event, index)}
      onFocus={() => onFocus(row.id)}
      onTouchStart={touchStart}
      onTouchMove={touchMove}
      onTouchEnd={touchEnd}
    >
      <div className="mswipe" aria-hidden="true">
        {marked ? 'Unmark' : 'Shortlist'}
      </div>
      {/* the moving layer: `display: contents` on desktop — invisible, the
          grid sees the cells exactly as before — and the opaque surface
          that travels with the finger on phones, revealing the static
          swipe panel beneath it (owner feedback: the row itself must
          move, not just the action sliding in) */}
      <div className="mbody" ref={bodyRef}>
        <div className="idx" role="gridcell">
          {row.entryLabel}
        </div>
        <div className="ncell" role="gridcell">
          <span className="mtile">{marked ? '✓' : row.initial}</span>
          <span className="nname">{row.name}</span>
          <span className="nsum">{row.summary}</span>
        </div>
        <div className="mfacts">
          <div className="cat" role="gridcell">
            {row.category}
          </div>
          <LicenseFact row={row} />
          <Fact className="dep" value={row.deploymentLabel} />
        </div>
        <Fact className="oss" value={row.ossYes ? 'YES' : null} />
        <Fact className="star" value={row.starsLabel} />
      </div>
    </div>
  );
}

export function SpecMatrix({
  rows,
  selectedId,
  shortlist,
  hiddenShortlisted,
  preHideEmpty,
  sortColumn,
  sortDirection,
  listActive,
  onSort,
  onSelect,
  onActivateRow,
  onToggleShortlist,
  onScanEnd,
  onClearFilters,
}: {
  rows: Array<MatrixRowView>;
  selectedId: string | null;
  shortlist: ReadonlySet<string>;
  hiddenShortlisted: boolean;
  /** True when the pre-hide filtered set is empty — the empty-state copy
      hinges on it: visible = matching − hidden, so an empty visible set
      with a non-empty matching set is hiding's work, and an empty
      matching set is the parameters' — regardless of hide state. */
  preHideEmpty: boolean;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  /** False while a full-screen phone view covers the list. Returning to
      the list restores focus to the scan — see the effect below. */
  listActive: boolean;
  onSort: (column: SortColumn) => void;
  onSelect: (id: string) => void;
  /** pressRow's callback: click/Enter activation. On phones the
      composition root also pushes detail; on desktop it is selection,
      identical to before. */
  onActivateRow: (id: string) => void;
  onToggleShortlist: (id: string) => void;
  /** Focus destination when a mark hides the last visible row. */
  onScanEnd: () => void;
  onClearFilters: () => void;
}) {
  const [focusId, setFocusId] = useState<string | null>(null);

  const sorted = useMemo(
    () => sortRows(rows, sortColumn, sortDirection),
    [rows, sortColumn, sortDirection],
  );

  // The roving tab stop is keyed by row id, never index: row-set changes —
  // every facet click, compare toggle and search keystroke — can never
  // strand it on the wrong logical row or past the end of the filtered
  // set. When the keyed row leaves the set the first row takes the stop;
  // when the row returns, the stop returns with it. Exactly one stop
  // whenever rows exist.
  const firstRow = sorted[0];
  const stopId =
    focusId !== null && sorted.some((row) => row.id === focusId)
      ? focusId
      : (firstRow?.id ?? null);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLElement>());
  const rowRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) {
      rowEls.current.set(id, el);
    } else {
      rowEls.current.delete(id);
    }
  }, []);

  // A re-sort or a new filtered scan starts at the top of the new ordering —
  // but a mark-vanish is not a new scan: rows are fixed-height, so at a
  // constant scrollTop the row below slides into the vanished row's exact
  // screen position and the scan continues without moving the eyes.
  const markVanishRef = useRef(false);
  useEffect(() => {
    if (markVanishRef.current) {
      markVanishRef.current = false;
      return;
    }
    const el = scrollerRef.current;
    if (el) {
      el.scrollTop = 0;
    }
  }, [sorted]);

  // The drawer is always populated: when nothing is selected, the first row
  // of the current view is. Layout effect so the drawer never paints empty.
  useLayoutEffect(() => {
    if (selectedId === null && sorted.length > 0) {
      const first = sorted[0];
      if (first) {
        onSelect(first.id);
      }
    }
  }, [selectedId, sorted, onSelect]);

  // Selection the matrix didn't originate (the drawer's same-class list)
  // must still be visible in the scan. Clicked/focused rows already are, so
  // a nearest-block scroll is a no-op for every other origin. Filtering
  // reveals the selected row the same way when it survives the filter — the
  // scroll reset above runs first, this runs after and wins; when the row
  // is filtered out there is nothing to reveal and the top-scan stands.
  // keyed on the rows prop, never the sorted array: a re-sort is a new
  // scan and must not yank the view back to the selected row.
  useEffect(() => {
    if (selectedId !== null) {
      rowEls.current.get(selectedId)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedId, rows]);

  // Returning to the list from a full-screen phone view restores the scan's
  // focus: the roving stop's row, exactly where the scan left it. Only the
  // false→true transition fires — mount never steals focus, and desktop
  // (where listActive never changes) never sees this at all.
  const wasActiveRef = useRef(listActive);
  useEffect(() => {
    const was = wasActiveRef.current;
    wasActiveRef.current = listActive;
    if (!listActive || was) {
      return;
    }
    if (stopId !== null) {
      rowEls.current.get(stopId)?.focus({ preventScroll: true });
    }
  }, [listActive, stopId]);

  function pressHeader(event: ReactMouseEvent<HTMLButtonElement>, column: SortColumn) {
    // Rows never carry focus across a re-sort: focus moves onto the control
    // deliberately, because Safari and Firefox on macOS never focus clicked
    // buttons and programmatic activation never does. Standard, correct
    // focus placement in every browser.
    event.currentTarget.focus();
    setFocusId(null);
    onSort(column);
  }

  // DOM focus — exactly what Tab produces — syncs the roving stop. No
  // scrolling, no selecting: focus alone.
  function focusRow(id: string) {
    setFocusId(id);
  }

  function pressRow(index: number) {
    const row = sorted[index];
    if (!row) {
      return;
    }
    // Deliberate focus, as with the sort buttons: clicking a row must put
    // keyboard focus on it in every browser, not almost every browser.
    rowEls.current.get(row.id)?.focus({ preventScroll: true });
    setFocusId(row.id);
    // pressRow is activation: on phones the composition root also pushes
    // detail, on desktop this is exactly the selection it always was.
    onActivateRow(row.id);
  }

  function moveFocus(index: number) {
    const next = Math.max(0, Math.min(sorted.length - 1, index));
    const row = sorted[next];
    if (!row) {
      return;
    }
    // Every row is always in the DOM, so focus lands synchronously and the
    // browser scrolls it into view — scroll-margin-top keeps it clear of
    // the sticky header. No effects, no retries, nothing to lose.
    rowEls.current.get(row.id)?.focus();
    // Keyboard navigation is the scan interface of a master-detail viewer:
    // moving the cursor moves the selection, and the drawer follows.
    onSelect(row.id);
  }

  // Shared by the `s` key and the swipe gesture: toggle the row's mark, and
  // when the row vanishes (hide active, newly marked) move focus+selection
  // deliberately before the DOM mutates — the target exists on both sides
  // of the mutation, so no flushSync is needed. Touch never sees the focus
  // half: focusing a row div is inert there, never a keyboard popover.
  function markRow(index: number) {
    const row = sorted[index];
    if (!row) {
      return;
    }
    const willVanish = hiddenShortlisted && !shortlist.has(row.id);
    onToggleShortlist(row.id);
    if (!willVanish) {
      return;
    }
    markVanishRef.current = true;
    const target = sorted[index + 1] ?? sorted[index - 1];
    if (target) {
      rowEls.current.get(target.id)?.focus();
      onSelect(target.id);
    } else {
      onScanEnd();
    }
  }

  function keyRow(event: ReactKeyboardEvent, index: number) {
    const page = Math.max(
      1,
      Math.floor(((scrollerRef.current?.clientHeight ?? 600) - HEAD_H) / ROW_H) - 1,
    );
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveFocus(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveFocus(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        moveFocus(0);
        break;
      case 'End':
        event.preventDefault();
        moveFocus(sorted.length - 1);
        break;
      case 'PageDown':
        event.preventDefault();
        moveFocus(index + page);
        break;
      case 'PageUp':
        event.preventDefault();
        moveFocus(index - page);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        pressRow(index);
        break;
      case 's':
      case 'S':
        if (event.ctrlKey || event.metaKey || event.altKey) {
          break;
        }
        event.preventDefault();
        markRow(index);
        break;
    }
  }

  return (
    <div
      className="matrix-scroll"
      role="grid"
      aria-label="Product specification matrix"
      aria-rowcount={sorted.length === 0 ? 2 : sorted.length + 1}
      ref={scrollerRef}
    >
      <div className="mhead" role="row" aria-rowindex={1}>
        {HEADERS.map((header) => {
          const active = header.column === sortColumn;
          return (
            <div
              className={header.right ? 'mth r' : 'mth'}
              role="columnheader"
              aria-sort={
                active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : undefined
              }
              key={header.column}
            >
              <button
                className={active ? 'msort act' : 'msort'}
                type="button"
                onClick={(event) => pressHeader(event, header.column)}
              >
                {header.label}
                <span className="srt">
                  {active ? (sortDirection === 'asc' ? '▲' : '▼') : '↕'}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {sorted.length === 0 ? (
        <div className="matrix-empty" role="row" aria-rowindex={2}>
          <div role="gridcell" aria-colspan={7}>
            <span>
              {preHideEmpty
                ? 'No rows match the current parameters.'
                : 'No visible rows — shortlisted rows are hidden.'}
            </span>
            <button type="button" className="empty-clear" onClick={onClearFilters}>
              Clear all
            </button>
          </div>
        </div>
      ) : (
        sorted.map((row, index) => (
          <Row
            key={row.id}
            row={row}
            index={index}
            selected={row.id === selectedId}
            marked={shortlist.has(row.id)}
            tabStop={row.id === stopId}
            onPress={pressRow}
            onKey={keyRow}
            onFocus={focusRow}
            onSwipeMark={markRow}
            rowRef={rowRef}
          />
        ))
      )}
    </div>
  );
}
