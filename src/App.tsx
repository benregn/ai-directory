import { useCallback, useEffect, useMemo, useState } from 'react';
import { ControlBar } from './components/ControlBar.tsx';
import { DetailDrawer } from './components/DetailDrawer.tsx';
import { FacetRail } from './components/FacetRail.tsx';
import { Masthead } from './components/Masthead.tsx';
import { ParameterStrip } from './components/ParameterStrip.tsx';
import { SpecMatrix } from './components/SpecMatrix.tsx';
import { listings } from './data/listings.ts';
import type { FilterState } from './filter-model.ts';
import { deriveFacets, emptyFilters, filterRows } from './filter-model.ts';
import type { SortColumn, SortDirection } from './matrix-model.ts';
import { deriveRows, initialDirection } from './matrix-model.ts';
import type { ValidCatalog } from './share-state.ts';
import {
  resolveInitialState,
  serializeViewerState,
  shortlistMarkdown,
  storeViewerState,
} from './share-state.ts';
import type { ThemePreference } from './theme.ts';
import {
  applyTheme,
  readThemePreference,
  storeThemePreference,
  subscribeSystemTheme,
} from './theme.ts';

/**
 * Composition root: the shared viewer state is plain React state.
 *
 * Selection is the viewer's single cursor: the matrix moves it (click,
 * arrows), the drawer's same-class list moves it, and the drawer renders
 * the record it names.
 *
 * Issue #6 adds the shortlist and makes the whole viewer state shareable:
 * filters, selection, shortlist and the hide-shortlisted mode serialize
 * into the URL live (replaceState — no history spam) and write through to
 * localStorage on every change. Initial state resolves once at mount with
 * the documented precedence — a URL carrying any recognized key wins over
 * storage completely, storage fills a clean URL, defaults otherwise
 * (share-state.ts pins the semantics). The catalog data is static, so the
 * rows, facets and the validation vocabularies compute once at module
 * scope rather than in hooks.
 *
 * The mobile pass (docs/mobile-adaptation-plan.md) adds two pieces of
 * phone-only state on top — never parallel selection models:
 *
 * - `view: 'list' | 'detail'` — the phone navigation machine. On phones
 *   master-detail can't be side-by-side, so tapping a row selects it AND
 *   pushes detail full-screen; back returns to the list with scroll and
 *   selection intact. At desktop widths the drawer is always visible and
 *   this state is inert: it is only ever set on phones, and the CSS that
 *   honors it exists only inside the phone media query.
 * - `filterOpen` — the refine screen's visibility, same deal.
 *
 * Sort state lifted here from the matrix: the phone control bar renders a
 * sort UI (column headers can't exist without columns), and two chrome
 * regions can only share one sort model if it lives above both.
 */
const rows = deriveRows(listings);
const facets = deriveFacets(rows);
const validCatalog: ValidCatalog = {
  ids: new Set(listings.map((listing) => listing.id)),
  categories: new Set(facets.categories.map((option) => option.value)),
  licenses: new Set(facets.licenses.map((option) => option.value)),
  deployments: new Set(facets.deployments.map((option) => option.value)),
  topics: new Set(facets.topics.map((option) => option.value)),
};

/** Stable catalog positions — the same numbering the matrix derives. */
const entryById = new Map(listings.map((listing, index) => [listing.id, index + 1]));

/** The phone breakpoint query — the one place the pixel value exists in JS. */
export const PHONE_QUERY = '(max-width: 767px)';

/** The layer token a pushed phone view leaves on its history entry —
    null/absent means the base list. history.state is `any` in the dom
    types, so the read goes through this one guard. */
function historyLayer(): string | undefined {
  const state: unknown = window.history.state;
  if (typeof state === 'object' && state !== null && 'layer' in state) {
    const layer = (state as { layer?: unknown }).layer;
    return typeof layer === 'string' ? layer : undefined;
  }
  return undefined;
}

/** Closing through a layer's own chrome (the ‹ Index bars, Apply) closes
    immediately AND backs out of the layer's history entry when it is the
    topmost — a close that skipped it would strand a ghost entry and cost
    the user a back press that visibly does nothing. */
function closeLayer(layer: 'detail' | 'refine', close: () => void) {
  close();
  if (historyLayer() === layer) {
    window.history.back();
  }
}

/**
 * Live phone-viewport state. jsdom in tests stubs matchMedia to match
 * nothing, so tests run the desktop path unless they install their own.
 */
function usePhoneViewport(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY);
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return phone;
}

export default function App() {
  const [initial] = useState(() =>
    resolveInitialState(window.location.search, localStorage, validCatalog),
  );
  const [filters, setFilters] = useState<FilterState>(initial.filters);
  const [selectedId, setSelectedId] = useState<string | null>(initial.selectedId);
  const [shortlist, setShortlist] = useState<ReadonlySet<string>>(new Set(initial.shortlist));
  const [hiddenShortlisted, setHiddenShortlisted] = useState(initial.hiddenShortlisted);
  const [sortColumn, setSortColumn] = useState<SortColumn>('star');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  // Theme is personal device state, deliberately outside the #6 write-through:
  // one fi-theme key in localStorage, never the share URL. Applied imperatively
  // to <html>; the system listener lives only while the preference is system.
  const [theme, setTheme] = useState<ThemePreference>(() => readThemePreference());
  const phone = usePhoneViewport();
  const [view, setView] = useState<'list' | 'detail'>('list');
  const [filterOpen, setFilterOpen] = useState(false);
  const filteredRows = useMemo(() => filterRows(rows, filters), [filters]);
  // Hiding is a row-set mutation exactly like filtering: the matrix never
  // knows why rows leave — its id-keyed focus contract is unchanged.
  const visibleRows = useMemo(
    () =>
      hiddenShortlisted ? filteredRows.filter((row) => !shortlist.has(row.id)) : filteredRows,
    [filteredRows, hiddenShortlisted, shortlist],
  );
  const clearFilters = () => setFilters(emptyFilters());

  useEffect(() => {
    applyTheme(theme);
    storeThemePreference(theme);
    if (theme !== 'system') {
      return;
    }
    return subscribeSystemTheme(() => applyTheme('system'));
  }, [theme]);

  // Write-through: every state change mirrors into the URL and storage.
  // The serialized form is canonical enough that a no-op change writes the
  // same string it read, so there is nothing to optimize away.
  useEffect(() => {
    const state = {
      filters,
      selectedId,
      shortlist: [...shortlist],
      hiddenShortlisted,
    };
    const serialized = serializeViewerState(state);
    try {
      // history.state is carried through: the phone navigation machine
      // pushes a layer token when detail or refine opens, and a bare null
      // here would wipe it off the entry the token belongs to.
      window.history.replaceState(
        window.history.state,
        '',
        serialized === '' ? window.location.pathname : `${window.location.pathname}?${serialized}`,
      );
    } catch {
      // Sandboxed embeddings can forbid replaceState: the share URL is a
      // convenience, never a reason to crash the viewer.
    }
    storeViewerState(localStorage, state);
  }, [filters, selectedId, shortlist, hiddenShortlisted]);

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  // Row activation is selection plus, on phones, navigation: the tap that
  // picks a record also pushes its detail full-screen. Arrow-key scanning
  // selects without activating, exactly as click-selection does on desktop.
  const handleActivateRow = useCallback(
    (id: string) => {
      setSelectedId(id);
      // A pushed view joins the browser history: the phone's back gesture
      // and the browser back button are how phone users leave a pushed
      // screen, and a state-only push makes both exit the whole site
      // (owner feedback). Chaining inside detail pushes nothing — the
      // layer is already open, its entry already on the stack.
      if (phone && view !== 'detail') {
        try {
          window.history.pushState({ layer: 'detail' }, '');
        } catch {
          // sandboxed embeddings: the layer still opens, only its history
          // participation is missing — closeDetail falls back to a direct
          // close because the token was never pushed
        }
        setView('detail');
      }
    },
    [phone, view],
  );

  const openRefine = useCallback(() => {
    try {
      window.history.pushState({ layer: 'refine' }, '');
    } catch {
      // same sandbox story as the detail push above
    }
    setFilterOpen(true);
  }, []);

  const closeDetail = useCallback(() => closeLayer('detail', () => setView('list')), []);
  const closeRefine = useCallback(() => closeLayer('refine', () => setFilterOpen(false)), []);

  // System back (and forward): the layers mirror whatever entry the
  // navigation lands on. The token survives write-through replaceStates
  // because the write-through carries history.state across.
  useEffect(() => {
    function onPopState() {
      const layer = historyLayer();
      setView(layer === 'detail' ? 'detail' : 'list');
      setFilterOpen(layer === 'refine');
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // One sort model for both chrome regions. Same-column presses toggle the
  // direction; a new column sorts in its documented initial direction —
  // the matrix's header buttons and the phone sort sheet share this exactly.
  const handleSort = useCallback(
    (column: SortColumn) => {
      if (column === sortColumn) {
        setSortDirection((dir) => (dir === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortColumn(column);
        setSortDirection(initialDirection(column));
      }
    },
    [sortColumn],
  );

  // explicit target state when the caller knows it (the drawer's toggle
  // reports the pressed state it asked for), toggle semantics otherwise
  const toggleShortlist = useCallback((id: string, marked?: boolean) => {
    setShortlist((current) => {
      const target = marked ?? !current.has(id);
      if (target === current.has(id)) {
        return current;
      }
      const next = new Set(current);
      if (target) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);

  // Compare is a targeting action, not an incremental one: pressing it
  // constrains the category facet to exactly that record's category,
  // replacing whatever category selection the user made by hand. Pressing
  // Compare on a record whose category is already the sole selected
  // category lifts the constraint — back to empty, honestly, not to the
  // pre-compare manual selection (restoring that would need stateful
  // memory nobody asked for). Every other filter — licenses, deployments,
  // topics, query, openSourceOnly — is never touched in either direction,
  // so Compare composes with the user's own constraints as a plain AND.
  const handleCompare = useCallback((categorySlug: string) => {
    setFilters((current) => ({
      ...current,
      categories:
        current.categories.length === 1 && current.categories[0] === categorySlug
          ? []
          : [categorySlug],
    }));
  }, []);

  const selectedListing = useMemo(
    () => listings.find((listing) => listing.id === selectedId) ?? null,
    [selectedId],
  );

  const markdown = useMemo(() => shortlistMarkdown(listings, shortlist), [shortlist]);

  const focusHideControl = useCallback(() => {
    document.getElementById('hide-shortlisted-control')?.focus();
  }, []);

  // The refine screen's apply-button count: what the scan would show under
  // these filters and hide mode. Phones only — desktop never calls it.
  const countResults = useCallback(
    (nextFilters: FilterState, hidden: boolean) => {
      const matching = filterRows(rows, nextFilters).length;
      if (!hidden) {
        return matching;
      }
      return filterRows(rows, nextFilters).filter((row) => !shortlist.has(row.id)).length;
    },
    [shortlist],
  );

  // Covered layers must not be interactive: when a full-screen phone view
  // is open, the list chrome underneath is inert. Desktop never covers, so
  // nothing is ever inert there — the condition names the phone explicitly.
  const listInert = phone && (view !== 'list' || filterOpen);

  return (
    <div
      className={`app${view === 'detail' ? ' detail-open' : ''}${filterOpen ? ' filter-open' : ''}`}
    >
      <Masthead
        query={filters.query}
        productCount={rows.length}
        categoryCount={facets.categories.length}
        inert={listInert}
        phone={phone}
        theme={theme}
        onQueryChange={(query) => setFilters((current) => ({ ...current, query }))}
        onThemeChange={setTheme}
      />
      <div className="shell">
        <FacetRail
          facets={facets}
          filters={filters}
          resultCount={visibleRows.length}
          totalCount={rows.length}
          shortlistCount={shortlist.size}
          shortlistMarkdown={markdown}
          hiddenShortlisted={hiddenShortlisted}
          phone={phone}
          countResults={countResults}
          onCloseRefine={closeRefine}
          onHiddenShortlistedChange={setHiddenShortlisted}
          onFiltersChange={setFilters}
        />
        <main inert={listInert}>
          {phone ? (
            <ControlBar
              filters={filters}
              categories={facets.categories}
              resultCount={visibleRows.length}
              sortColumn={sortColumn}
              sortDirection={sortDirection}
              onSort={handleSort}
              onOpenRefine={openRefine}
              onFiltersChange={setFilters}
            />
          ) : (
            <ParameterStrip
              filters={filters}
              categories={facets.categories}
              resultCount={visibleRows.length}
              onFiltersChange={setFilters}
            />
          )}
          <SpecMatrix
            rows={visibleRows}
            selectedId={selectedId}
            shortlist={shortlist}
            hiddenShortlisted={hiddenShortlisted}
            preHideEmpty={filteredRows.length === 0}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            listActive={view === 'list'}
            onSort={handleSort}
            onSelect={handleSelect}
            onActivateRow={handleActivateRow}
            onToggleShortlist={toggleShortlist}
            onScanEnd={focusHideControl}
            onClearFilters={clearFilters}
          />
        </main>
        <DetailDrawer
          listing={selectedListing}
          entry={selectedId === null ? null : (entryById.get(selectedId) ?? null)}
          total={listings.length}
          shortlisted={selectedId !== null && shortlist.has(selectedId)}
          phone={phone}
          detailActive={view === 'detail'}
          onBack={closeDetail}
          onToggleShortlist={toggleShortlist}
          onCompare={handleCompare}
          onSelect={handleSelect}
        />
      </div>
    </div>
  );
}
