import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Checkbox, CheckboxGroup, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import type { FacetOptions, FilterState } from '../filter-model.ts';
import { emptyFilters } from '../filter-model.ts';
import { CopyAction } from './CopyAction.tsx';
import './FacetRail.css';

function FacetCheckbox({
  value,
  label,
  count,
  checked,
}: {
  value: string;
  label: string;
  count?: number;
  checked: boolean;
}) {
  return (
    <label className={checked ? 'ck' : undefined} title={label}>
      <Checkbox
        value={value}
        aria-label={count === undefined ? label : `${label} ${count}`}
      >
        <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
      </Checkbox>
      <span className="facet-text">{label}</span>
      {count !== undefined && <em>{count}</em>}
    </label>
  );
}

/**
 * Left facet rail: checkbox facets in the mock's sections, driven by catalog data.
 *
 * The phone pass (docs/mobile-adaptation-plan.md §3.4) makes the rail a
 * full-screen pushed view with a draft-apply model, unlike desktop's live
 * filtering: every constraint's effect is visible in the apply button's
 * live count before committing, `‹ Index` discards the session, and
 * `Show N results` commits it. The draft covers the hide-shortlisted mode
 * too so the screen's semantics are uniform; the shortlist itself is never
 * draft state — marking happens in the scan, not here. While the screen is
 * closed the draft tracks the committed props on every change, so opening
 * it always starts from the honest current state.
 */
export function FacetRail({
  facets,
  filters,
  resultCount,
  totalCount,
  shortlistCount,
  shortlistMarkdown,
  hiddenShortlisted,
  phone,
  countResults,
  onCloseRefine,
  onHiddenShortlistedChange,
  onFiltersChange,
}: {
  facets: FacetOptions;
  filters: FilterState;
  resultCount: number;
  totalCount: number;
  shortlistCount: number;
  shortlistMarkdown: string;
  hiddenShortlisted: boolean;
  phone: boolean;
  /** The apply button's live count: rows visible under a candidate state. */
  countResults: (nextFilters: FilterState, hidden: boolean) => number;
  onCloseRefine: () => void;
  onHiddenShortlistedChange: (hidden: boolean) => void;
  onFiltersChange: (filters: FilterState) => void;
}) {
  const [showAllTopics, setShowAllTopics] = useState(false);
  const [draft, setDraft] = useState<{ filters: FilterState; hidden: boolean }>({
    filters,
    hidden: hiddenShortlisted,
  });

  // The draft tracks the committed state continuously. While the refine
  // screen covers the viewer nothing can commit underneath it, so opening
  // the screen is always a clean initialization and the draft is never
  // clobbered mid-session.
  useEffect(() => {
    // intentional prop-sync: the phone draft mirrors committed filters so a
    // reopen after chip-dismissals or Clear all never shows a stale session.
    // oxlint-disable-next-line react/set-state-in-effect
    setDraft({ filters, hidden: hiddenShortlisted });
  }, [filters, hiddenShortlisted]);

  // Effective state: the draft on phones, the live committed state on
  // desktop. Every checkbox below binds and writes through these two.
  const eff = phone ? draft.filters : filters;
  const effHidden = phone ? draft.hidden : hiddenShortlisted;

  const writeFilters = (next: FilterState, source?: string) => {
    if (phone) {
      setDraft((current) => ({ ...current, filters: next }));
    } else if (source === 'agent') {
      flushSync(() => onFiltersChange(next));
    } else {
      onFiltersChange(next);
    }
  };

  const writeHidden = (next: boolean, source?: string) => {
    if (phone) {
      setDraft((current) => ({ ...current, hidden: next }));
    } else if (source === 'agent') {
      flushSync(() => onHiddenShortlistedChange(next));
    } else {
      onHiddenShortlistedChange(next);
    }
  };

  // Apply commits the whole draft as one composition-root write; back
  // discards it. Both close the screen — the difference is only commitment.
  function apply() {
    onHiddenShortlistedChange(draft.hidden);
    onFiltersChange(draft.filters);
    onCloseRefine();
  }

  // A discarded session resets the draft here and now: the prop-sync effect
  // can't do it — nothing committed, so nothing changed for it to observe —
  // and without the reset the next opening would inherit the discard.
  function back() {
    setDraft({ filters, hidden: hiddenShortlisted });
    onCloseRefine();
  }

  const draftCount = countResults(draft.filters, draft.hidden);
  const visibleTopics = facets.topics.filter(
    (option, index) => showAllTopics || index < 4 || eff.topics.includes(option.value),
  );

  return (
    <aside className="rail">
      {phone && (
        <div className="railback">
          <button type="button" className="rbk" onClick={back}>
            <span className="arr" aria-hidden="true">
              ‹
            </span>{' '}
            Index
          </button>
          <b>Refine by</b>
          <span className="rcount mono">
            {draftCount} / {totalCount}
          </span>
        </div>
      )}
      <div className="railbody">
        <div className="railhead">
          <b>Refine by</b>
          <span className="mono">
            {resultCount} / {totalCount}
          </span>
        </div>

        <div className="facet">
          <h3 id="facet-category">Category</h3>
          <CheckboxGroup
            aria-labelledby="facet-category"
            value={eff.categories}
            onValueChange={(categories, details) =>
              writeFilters({ ...eff, categories }, details.source)
            }
          >
            {facets.categories.map((option) => (
              <FacetCheckbox
                key={option.value}
                value={option.value}
                label={option.label}
                count={option.count}
                checked={eff.categories.includes(option.value)}
              />
            ))}
          </CheckboxGroup>
        </div>

        <div className="facet">
          <h3 id="facet-license">License</h3>
          <CheckboxGroup
            aria-labelledby="facet-license"
            value={eff.licenses}
            onValueChange={(licenses, details) =>
              writeFilters({ ...eff, licenses }, details.source)
            }
          >
            {facets.licenses.map((option) => (
              <FacetCheckbox
                key={option.value}
                value={option.value}
                label={option.label}
                checked={eff.licenses.includes(option.value)}
              />
            ))}
          </CheckboxGroup>
        </div>

        <div className="facet">
          <h3 id="facet-deployment">Deployment</h3>
          <CheckboxGroup
            aria-labelledby="facet-deployment"
            value={eff.deployments}
            onValueChange={(deployments, details) =>
              writeFilters({ ...eff, deployments }, details.source)
            }
          >
            {facets.deployments.map((option) => (
              <FacetCheckbox
                key={option.value}
                value={option.value}
                label={option.label}
                checked={eff.deployments.includes(option.value)}
              />
            ))}
          </CheckboxGroup>
        </div>

        <div className="facet">
          <h3>Open source</h3>
          <label className={eff.openSourceOnly ? 'ck' : undefined}>
            <Checkbox
              checked={eff.openSourceOnly}
              onCheckedChange={(checked, details) =>
                writeFilters({ ...eff, openSourceOnly: checked === true }, details.source)
              }
            >
              <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
            </Checkbox>
            <span className="facet-text">Open source only</span>
          </label>
        </div>

        {/* Issue #6: the shortlist is personal scan state, not a catalog
            facet — it sits apart from the mock's facet grammar, after the
            last binary refinement and before the expandable topics. The
            trailing count is the rail's own count grammar; the hint line is
            the one piece of instructional print furniture in the rail, there
            because the row-level marking affordance is otherwise
            undiscoverable — the keyboard's `s` on desktop, the swipe on
            phones. */}
        <div className="facet">
          <h3>Shortlist</h3>
          <label className={effHidden ? 'ck' : undefined}>
            <Checkbox
              id="hide-shortlisted-control"
              aria-label={`Hide shortlisted ${shortlistCount}`}
              checked={effHidden}
              onCheckedChange={(checked, details) =>
                writeHidden(checked === true, details.source)
              }
            >
              <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
            </Checkbox>
            <span className="facet-text">Hide shortlisted</span>
            <em>{shortlistCount}</em>
          </label>
          <CopyAction
            label="Copy shortlist as markdown"
            className="more copymd"
            text={shortlistMarkdown}
            disabled={shortlistCount === 0}
            title={
              shortlistCount === 0
                ? phone
                  ? 'Nothing shortlisted yet — swipe a row to mark it'
                  : 'Nothing shortlisted yet — press S on a row'
                : `Copy ${shortlistCount} ${shortlistCount === 1 ? 'entry' : 'entries'} as paste-ready markdown`
            }
          />
          <p className="slhint">
            {phone ? 'Swipe a row to mark it' : 'Press S on a row to mark it'}
          </p>
        </div>

        <div className="facet">
          <h3 id="facet-topics">Topics</h3>
          <CheckboxGroup
            aria-labelledby="facet-topics"
            id="facet-topic-options"
            value={eff.topics}
            onValueChange={(topics, details) => writeFilters({ ...eff, topics }, details.source)}
          >
            {visibleTopics.map((option) => (
              <FacetCheckbox
                key={option.value}
                value={option.value}
                label={option.label}
                checked={eff.topics.includes(option.value)}
              />
            ))}
          </CheckboxGroup>
          {facets.topics.length > 4 && (
            <button
              type="button"
              className="more"
              aria-expanded={showAllTopics}
              aria-controls="facet-topic-options"
              onClick={() => setShowAllTopics((show) => !show)}
            >
              {showAllTopics ? 'Show fewer topics' : 'Show all topics →'}
            </button>
          )}
        </div>
      </div>
      {phone && (
        <div className="railfoot">
          <button
            type="button"
            className="rclearall"
            onClick={() => setDraft((current) => ({ ...current, filters: emptyFilters() }))}
          >
            Clear all
          </button>
          <button type="button" className="rapply" onClick={apply}>
            Show {draftCount} {draftCount === 1 ? 'result' : 'results'}
          </button>
        </div>
      )}
    </aside>
  );
}
