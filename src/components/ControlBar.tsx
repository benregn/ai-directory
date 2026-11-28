import { useEffect, useRef, useState } from 'react';
import type { FacetOption, FilterState } from '../filter-model.ts';
import { clearFilter, emptyFilters, stripParameters } from '../filter-model.ts';
import type { SortColumn, SortDirection } from '../matrix-model.ts';
import { SORT_COLUMNS, SORT_COLUMN_LABELS } from '../matrix-model.ts';
import './ControlBar.css';

/**
 * Phone control bar — the parameter strip's mobile successor
 * (docs/mobile-adaptation-plan.md §3.2). Two desktop systems translate into
 * one wash bar: the rail's persistent presence becomes the Refine entry
 * point, and column-header sorting — impossible without columns — becomes
 * the Sort action sheet. The strip's core honesty survives in the chips
 * row: whenever anything constrains the register, exactly what constrains
 * it is visible and dismissible without opening anything.
 *
 * The sort sheet is the correct use of a sheet: seven short rows,
 * genuinely transient. Same sort model as desktop — tapping the active
 * column toggles its direction, a new column takes its initial direction —
 * because both chrome regions call the composition root's one handler.
 */
export function ControlBar({
  filters,
  categories,
  resultCount,
  sortColumn,
  sortDirection,
  onSort,
  onOpenRefine,
  onFiltersChange,
}: {
  filters: FilterState;
  categories: Array<FacetOption>;
  resultCount: number;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
  onOpenRefine: () => void;
  onFiltersChange: (filters: FilterState) => void;
}) {
  const [sortOpen, setSortOpen] = useState(false);
  const parameters = stripParameters(filters, categories);
  const active = parameters.filter((param) => param.active);

  // The sheet is transient chrome: Escape closes it, and it never
  // outlives the bar that owns it.
  useEffect(() => {
    if (!sortOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSortOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sortOpen]);

  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sortOpen) {
      sheetRef.current?.querySelector<HTMLElement>('.sortsheet-row.act, .sortsheet-row')?.focus();
    }
  }, [sortOpen]);

  function pickSort(column: SortColumn) {
    onSort(column);
    setSortOpen(false);
  }

  return (
    <div className="cbar-wrap">
      <div className="cbar" aria-label="Scan controls">
        <button
          type="button"
          className={active.length > 0 ? 'cb-btn on' : 'cb-btn'}
          onClick={onOpenRefine}
        >
          Refine
          {active.length > 0 && <span className="cbdge">{active.length}</span>}
        </button>
        <button
          type="button"
          className="cb-btn"
          aria-haspopup="dialog"
          aria-expanded={sortOpen}
          onClick={() => setSortOpen((open) => !open)}
        >
          Sort&nbsp;·&nbsp;<b>{SORT_COLUMN_LABELS[sortColumn]}</b>&nbsp;
          <span aria-hidden="true">{sortDirection === 'asc' ? '↑' : '↓'}</span>
        </button>
        <span className="cb-res">
          {resultCount} {resultCount === 1 ? 'result' : 'results'}
        </span>
      </div>
      {active.length > 0 && (
        <div className="cb-chips" aria-label="Active parameters">
          {active.map((param) => (
            <span className="cb-chip" key={param.key} title={`${param.label}: ${param.value}`}>
              <button
                type="button"
                className="cb-chip-x"
                aria-label={`Clear ${param.label}`}
                onClick={() => onFiltersChange(clearFilter(filters, param.key))}
              >
                ×
              </button>
              {param.label}: <b>{param.value}</b>
            </span>
          ))}
          <button
            type="button"
            className="cb-clearall"
            onClick={() => onFiltersChange(emptyFilters())}
          >
            Clear all
          </button>
        </div>
      )}
      {sortOpen && (
        <>
          <button
            type="button"
            className="sortsheet-veil"
            aria-label="Close sort menu"
            onClick={() => setSortOpen(false)}
          />
          <div className="sortsheet" role="dialog" aria-label="Sort register" ref={sheetRef}>
            {SORT_COLUMNS.map((column) => {
              const activeCol = column === sortColumn;
              return (
                <button
                  type="button"
                  key={column}
                  className={activeCol ? 'sortsheet-row act' : 'sortsheet-row'}
                  onClick={() => pickSort(column)}
                >
                  {SORT_COLUMN_LABELS[column]}
                  {activeCol && (
                    <span className="sortsheet-dir" aria-hidden="true">
                      {sortDirection === 'asc' ? '↑' : '↓'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
