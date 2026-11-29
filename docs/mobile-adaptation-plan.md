# Mobile adaptation plan — Factory Index viewer

Status: **DECIDED — ready to implement.** All seven design decisions were made by the owner in the Plannotator Inbox thread "Mobile adaptation plan" (2025-11-28). Companion artifacts: decision mocks in `.impeccable/mocks/decision/mobile-*.html` (`mobile-matrix-cards.html` and `mobile-detail-push.html` are the corrected final references), screenshots in `.impeccable/mocks/mobile/shots/`.

## Decisions (owner, final)

| # | Question | Decision |
|---|---|---|
| 1 | Usage context | **Triage on the go** — scan/filter/shortlist must work well; heavy operations stay desktop-leaning |
| 2 | Device scope | **Phones now** — tablet-aware breakpoint choices, but only phones designed and tested |
| 3 | Matrix transformation | **Cards** — with two owner corrections: the summary must be visible even truncated ("going only by name makes no sense — better than nothing"), and no bare context-free `YES` for open source |
| 4 | Detail access | **Full-screen push** — back bar, list scroll preserved |
| 5 | Filter container | **Full screen** — rail grammar in a pushed view, live-counted apply |
| 6 | Row-level marking | **Swipe the row** — platform-standard list action, zero permanent chrome |
| 7 | Feature parity | **Compare is desktop-only** — everything else ports; category narrowing remains possible on phones through the ordinary category facet |

Amendment on review of the final cards mock (same thread): **drop the entry numbers from mobile cards** — the scan carries no catalog numbering.

---

## 0. What this plan is

The viewer was built as a fixed-density desktop register — `index.css` carries the honest `shortcut:` comment: *"no small-viewport policy yet, upgrade when a responsive pass is scheduled."* This is that pass.

The brief's anti-goals bind the whole plan: **no mobile-first compromises that cost desktop density, no pagination of the 239, no invented data, no marketing chrome.** Everything below is additive: the desktop layout, density, and interaction contract are untouched at widths that can carry them; mobile is a parallel expression of the same Parametric Parts Catalog world, not a compromise of it.

Adaptation is rethinking, not scaling. Nothing at 390px can be the desktop instrument shrunk — the rail (230px) + drawer (348px) alone exceed every phone's width, and the matrix compresses to zero. The question this plan answers is what scanning, refining, inspecting and shortlisting *mean* on a touch screen — while keeping the register's identity: mono machine facts, honest absence, print-catalog density, the entry numbering.

## 1. Diagnosis (what mobile breaks today)

Evidence: `impeccable shot` at 1440×900 vs 390×844 — at phone width the matrix, the primary content, is literally invisible.

| Desktop assumption | Mobile reality |
|---|---|
| Horizontal flex frame, fixed-width rail + drawer | Rail + drawer alone (578px) exceed every phone; matrix squeezed to zero width |
| 27px rows | 44px minimum touch target — density floor is physical, not aesthetic |
| 7-column grid, sortable column headers | ~5 of 7 columns cannot fit; header row has no mobile form |
| Keyboard scan: arrows, `s` to mark | No keyboard on the primary input method; `s` is today the *only* row-level marking path |
| Click-selects-row, always-visible drawer | Master-detail side-by-side impossible; detail needs a navigation pattern |
| Always-visible facet rail | No persistent screen real estate; filtering must be summoned |
| 10–12.5px type, 12px checkboxes | Below comfortable touch/read floor; search input at 11px triggers iOS auto-zoom |
| `height: 100vh` fixed frame | Mobile browser chrome makes `vh` unreliable — needs `dvh` |
| `viewport` meta without `viewport-fit=cover` | Notch/home-indicator unsafe on modern phones |
| Hover states on rows, sort buttons | Hover does not exist on the primary input method |

What survives untouched: the data pipeline (irrelevant to viewport), the state model (filters/selection/shortlist/hide + URL/localStorage write-through is device-independent), the design tokens, the component inventory.

## 2. Architecture: one tree, two layout systems

The core decision — and the cheapest correct one. **No forked components, no mobile/desktop component duplication.** The same React tree renders both; CSS media queries transform geometry; a small amount of new state handles what only mobile needs (open/closed chrome).

### 2.1 The mechanism

- **One DOM, repositioned by CSS.** `FacetRail`, `SpecMatrix`, `DetailDrawer` remain single-source components. Inside the phone breakpoint, the rail and drawer become fixed full-screen views instead of flex columns; the matrix rows restyle in place.
- **Selection stays the single cursor** — exactly as on desktop. Mobile adds a *navigation state machine* on top, not a parallel selection model:
  - `view: 'list' | 'detail'` — phones only; meaningless (inert) at desktop widths. Tapping a row selects it **and** moves to `detail`; `‹ Index` back returns to `list` with scroll position preserved. Same-class chaining inside detail *replaces* the detail content in place (back always returns to the list, never walks the chain) — same-class inspection is one context, as it is in the desktop drawer.
  - `filterOpen: boolean` — phones only; the refine screen's visibility.
  - Initial state on phones is always `list` — the auto-select-first-row contract stays (it keeps state uniform across platforms), but selection never auto-opens detail.
- **Resize across the breakpoint** mid-session: the mobile-only states are inert at desktop widths (the drawer is always visible there regardless), so nothing corrupts; no reset logic needed.
- **JS breakpoint awareness** where behavior genuinely diverges (tap-row semantics, gesture handling) via one `matchMedia('(max-width: 767px)')` listener at the composition root, passed as props — never scattered per-component.

### 2.2 Breakpoints, content-driven

- **≥ 1024px — desktop:** unchanged. This is the smallest width at which rail (230) + drawer (348) + viable matrix (~450) coexist.
- **< 768px — phone:** this plan.
- **768–1023px — tablet:** out of implementation scope (owner: phones now). The tablet question stays open rather than answered badly by accident: at these widths the phone layout extends upward harmlessly, and a future hybrid (matrix + drawer, rail in overlay) needs no decision made today reversed.

### 2.3 Frame and environment fixes (platform taxes, all cheap)

- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` — adds notch support.
- `100vh` → `100dvh` (with `vh` fallback) so browser chrome doesn't clip the frame.
- `env(safe-area-inset-*)` padding on the masthead top and the lowest fixed chrome.
- Search input at **16px minimum** — kills the iOS focus auto-zoom. Non-negotiable regardless of every other decision.
- `(hover: none)` / `(pointer: coarse)` media features — not just width — govern hover-dependent affordances, because screen size is not input method.

## 3. The mobile surface, region by region

### 3.1 Masthead — compressed, search keeps its place

One dark row, 52px: tile + compressed wordmark + flexible search field + Copy link (final reference: the shared frame in every mock).

- Wordmark holds at 12px letterspaced — brand presence matters because mobile arrivals are often share-recipients seeing the product for the first time.
- Search is flexible-width and primary: mobile usage is disproportionately *lookup*. Placeholder shortens to "Search products" (the count already lives in the control bar).
- Copy link stays in the masthead — the state-carrying share URL is *more* important on mobile, where sharing happens, not less.
- Nav furniture (Index/Categories/Topics/About — inert `#` links) drops on phone. It is decorative on desktop; decorative chrome is a luxury mobile width cannot carry.
- CAT. NO. and the products/categories count drop from the masthead; the count is redundant with the control bar's result readout.

### 3.2 Control bar — the parameter strip's mobile successor

44px wash bar under the masthead: **Refine** · **Sort** · result count. New chrome — the honest mobile translation of two desktop systems at once:

- **Refine** opens the refine screen (§3.4). With active filters it carries a count badge (`Refine · 2`) and tints blue.
- **Sort** replaces the column-header sort UI, which cannot exist without column headers. Tap opens a small transient action sheet — the correct use of sheets: short content, genuinely transient — listing the seven column vocabularies (`#`, Product, Category, License, Deployment, OSS, Stars) with the active one marked and direction toggling on repeat-tap. Same sort model, same initial directions, no new concepts.
- **Result count** — the strip's `239 results` readout, unchanged grammar.
- **Active-parameter chips**: when any filter is active, a second horizontally-scrollable row appears below the bar carrying the active parameters as dismissible chips (`× MIT`, `× Engineering factories`). This preserves the parameter strip's core honesty — *you can always see exactly what constrains the register* — in mobile grammar. When nothing constrains, the row doesn't exist, exactly as the desktop strip reads `any`.

### 3.3 The matrix — cards, with the owner's corrections (DECIDED)

**Chosen direction: cards** (final reference: `mobile-matrix-cards.html`). The owner's reasoning settles what scanning is on mobile: *"Going only by name makes no sense — meet the description even if it gets truncated, better than nothing."* The summary is scan content, not detail content; cards are the only tested direction that carries it.

Card structure (~105–110px, ~7 per viewport), in the register's grammar — hairline rules, no radius, no shadows:

- **Line 1:** tile 24px · name (15.5px semibold, truncating) · stars (mono tabular, right). **No entry numbers in the mobile scan (owner call, annotated on the v2 mock):** the catalog number stays reachable in detail's `ENTRY n / 239` crumb and footer, but the phone scan doesn't cross-reference it, and the freed width goes to name and summary. The `#` sort vocabulary remains — catalog order is an ordering, meaningful whether or not the numbers display.
- **Line 2:** the summary, two lines clamped with a real ellipsis (12.5px/1.42). Truncated is better than absent — the owner's explicit call.
- **Line 3:** the mono fact line — `Category · Licensing · Deployment`.
- **Marked state:** tile turns blue with ✓, exactly as on desktop. **Selected state** persists on return from detail — it is the scan-resumption waypoint.
- The whole card is the tap target — far beyond the 44px floor.

**The licensing slot — the owner's copy correction, settled with data.** No bare `YES` can appear in the fact line: on desktop the `OSS` column header gives `YES` its referent; in a flowing fact line it has none. The owner offered either license-presence-is-enough or a literal `OSS` token; the dataset picks the refinement:

- 85 rows carry both a license id and `oss: true` — a present license *always* means open source (**zero** rows have a license id without it), so an OSS token beside `MIT` is pure redundancy.
- 111 rows are proprietary with no license id — they already render `Proprietary` in the license slot (the existing derived-label rule).
- **17 rows are open source with no license id** — "license presence is enough" would erase their only positive open-source signal.
- 26 rows are fully unspecified — honest absence.

So the licensing slot becomes a **precision ladder**, exactly extending the desktop's existing derivation one step: `SPDX id` → `Proprietary` (oss false) → **`OSS`** (oss true, license unspecified — the literal token the owner asked for, self-labeling in the scan) → `—` (unknown). Every slot position always carries the most precise licensing fact the data honestly has.

**Implementation notes.** The card transformation remains almost entirely CSS on the existing row DOM: the `idx` cell is `display:none` at phone width; `ncell` becomes `display: contents` so tile/name/summary participate directly in the row's card grid; `cat/lic/dep` flow onto line three with `·` separators from `::before`; the `oss` cell is `display:none` at phone width. The one content-level addition: the licensing-slot ladder needs the literal `OSS` available for those 17 rows, which text content cannot do per-platform — implementation is a small conditional span inside the license cell (present in the DOM only for license-null + oss-true rows), hidden at desktop widths, shown on phones. Sorting, selection, roving focus, the keyboard contract and absence rendering operate on data and ids, never on layout — they are untouched by construction.

- **No virtualization** carries over — 239 plain rows is trivial on modern phones too. (`content-visibility` is a possible future optimization, explicitly *not* planned: measure first.)
- Cards are uniform-height in practice (every line truncates), so the fixed-height scan contract — mark-vanish scroll stability — survives.
- The sticky column-header row is `display:none` on phone — its sort function moved to the control bar.
- Landscape phones: no special layout; everything functions, density drops. Deliberate non-optimization, stated honestly.

### 3.4 Refining — full screen (DECIDED)

The rail's checkbox grammar ports untouched — sections, counts, `Show all topics`, shortlist section — into a full-screen pushed view with its own dark chrome (`‹ Index` + `Refine by` + live `n / 239` count). Final reference: `mobile-filter-screen.html`.

- **Apply model**: unlike desktop's live filtering, mobile filtering applies through a `Show N results` button whose count updates live as checkboxes toggle — the effect of every constraint is visible before committing, one tap returns to the scan. `Clear all` beside it.
- Checkbox rows become 44px touch targets; the checkbox glyph grows 12px → 20px.
- The rail's `Press S on a row` hint becomes the swipe hint (`Swipe a row to shortlist it`) — discoverability for the chosen gesture.
- The shortlist section — hide-shortlisted toggle, copy-as-markdown — lives here on mobile, scan-adjacent personal state exactly as the rail treats it on desktop.

### 3.5 Detail — full-screen push (DECIDED)

Tap a card → the drawer canon takes the full screen: back bar (`‹ Index` + entry-position crumb), category pill, name, actions, fact rows, overview, same-class, entry footer. Back returns to the list with scroll and selection intact. Final reference: `mobile-detail-push.html`.

- Drawer markup ports nearly unchanged, breathed to touch size: actions 40px+, fact rows min-height 32px, overview 13.5px/1.55.
- **Actions row is two buttons on phones — `Open listing` and `Shortlist`. Compare is desktop-only (owner decision, §3.7).** The detail drawer's fact rows keep their labeled `OPEN SOURCE — yes` grammar: labeled facts are self-describing, unlike the scan line — the owner's copy correction does not apply here.
- The inert `✕` stays absent: back-navigation is the honest exit, the desktop reasoning transfers.
- Same-class chaining replaces detail content in place; back always returns to the list.
- Focus management: moving to detail focuses the record `h2` (the existing same-class pattern), so screen readers announce the new record immediately.

### 3.6 Row-level shortlist marking — swipe (DECIDED)

**Swipe left on a card reveals Mark/Unmark** — the platform-standard list action. Zero permanent row chrome (the desktop's no-239-buttons discipline survives), no accidental mutations, fast scan-mark rhythm once learned; discoverability carried by the hint line in the refine screen.

- Gesture machinery: horizontal translate on touchmove with a threshold, vertical scroll always wins — the gesture must never trap the scan. This is the plan's one piece of genuinely new interaction machinery; keep it small.
- The `s` key keeps working unchanged for hardware keyboards — touch gestures are additive, never a replacement. The mark-vanish scroll-stability contract applies to gesture marks exactly as to key marks.
- The tile remains the visual mark carrier — blue with ✓ — unchanged.

### 3.7 What mobile does not do (DECIDED)

- **Compare (the drawer's category-constrain shortcut) is desktop-only.** It degrades gracefully by design: the capability it shortcuts — narrowing to one category — remains fully available on phones through the ordinary category facet in the refine screen; what stays behind is only the one-tap shortcut. The desktop keeps it untouched.
- Everything else ports: copy link, copy shortlist as markdown, hide-shortlisted, sort, search, all facets, all detail content.

## 4. States, edge cases, honesty inventory

- **Empty results** — the existing two-case copy (no matches vs all-hidden) ports unchanged; `Clear all` grows to touch size.
- **Sparse cards** — absence renders as `—` throughout; verified in the final mock with the real `8090` record (Proprietary, no stars, no deployment) and `Multica` (the literal-`OSS` case).
- **Truncation disclosure** — long deployment lists (`Local, Cloud, Self-hosted`) truncate in the card fact line when they must; the full fact set is one tap away in detail. This is the one honest deviation from the never-truncate-machine-facts rule, forced by physics, disclosed deliberately. Summaries truncate by design (owner decision).
- **First visit vs returning** — localStorage restoration is device-independent; a peer opening a shared URL on their phone gets the shared state in mobile form. Nothing to build.
- **Hardware keyboard on mobile** — full keyboard contract (arrows, `s`, Enter) remains live; focus rings unchanged.
- **Screen readers** — the grid semantics survive the CSS transformation because the DOM is unchanged; one addition: moving to detail focuses the record heading (existing same-class pattern).
- **Touch + mouse hybrids** — input-method media queries, not width, govern hover/target affordances.
- **Thumb reach** — primary scan interactions are vertical-scan natural; no special thumb-zone layout. Stated, not designed-for.

## 5. Implementation sequence

Ordered so each phase ships working software:

1. **Frame taxes** — viewport meta, `dvh`, safe areas, 16px search input. *Small.*
2. **Navigation state machine** — `view` + `filterOpen` state, breakpoint listener, full-screen containment CSS for rail and drawer. Mobile becomes usable (if unpolished) here. *The structural core.*
3. **Control bar** — Refine/Sort/count + active-parameter chips + sort action sheet. *New chrome, self-contained.*
4. **Card transformation** — card grid CSS, licensing-slot span, header suppression. *Mostly CSS on near-unchanged DOM.*
5. **Refine screen** — rail-in-push, touch-sized checkboxes, apply/count footer.
6. **Detail push** — back bar, touch sizes, focus management, two-action row.
7. **Swipe marking** — the gesture machinery; hint copy.
8. **Verification pass** — real-device evidence per the adapt playbook: one real iPhone, one real Android; gestures exercised, not just widths (`impeccable shot` verifies layout, never a gesture); landscape; slow-network sanity. `$impeccable polish` afterward.

## 6. What this plan deliberately does not do

- **No tablet hybrid** — owner-scoped to phones now; nothing decided today blocks it later.
- **No responsive images/assets** — the viewer has no imagery; the tiles are type.
- **No performance work** — 239 plain cards is fine; measure before optimizing, never before.
- **No PWA/offline shell** — the data is already static and local; a service worker is a separate product decision, not an adaptation one.
- **No changes to desktop** — anything that would cost desktop density is out by the brief's own anti-goals. (The licensing-slot span is invisible at desktop widths; no desktop pixel moves.)
- **No redesign** — the Parametric Parts Catalog world is preserved, extended downward. DESIGN.md remains a separate documentation debt (the world is currently documented only by the code and the mocks).

---

## Implementation record (shipped)

Implemented in the plan's phase order; all verification exercised real interactions in a browser at 390×844 and 1440×900 rather than width-checks alone. 152 tests pass (14 new phone-path tests in `src/mobile.test.tsx`: navigation state machine, draft-apply semantics, licensing ladder, swipe gesture commit/threshold/vertical-wins/suppression contracts); `tsc` and `oxlint` clean.

Architecture landed as specified: one tree, two layout systems. `usePhoneViewport()` at the composition root; `view` + `filterOpen` navigation state inert at desktop widths; sort state lifted from SpecMatrix into the root so matrix headers and the phone sort sheet share it. No component forking anywhere; every transformation is media-query geometry on the same DOM.

Deviations from the plan text, all small:

- **The swipe panel measures 96px, not the mock's approximate width** — the commit threshold is 64px of reveal. Vertical-dominant drags cancel within 8px of slop; scrolling always wins.
- **The programmatic navigation focus ring is suppressed on phones** (`DetailDrawer.css`) — touch activation made it paint noise on the detail heading; desktop keeps its keyboard-modality signal.
- **The fact line keeps its approved 9.5px mono.** `impeccable detect` flags sub-11px functional text across the app, but those findings are the design world's existing texture (the desktop matrix body is 10px throughout) — the scan ran at desktop width and pre-dates this pass. The mobile surfaces inherit the same texture the owner approved in the mocks; the tension is noted here honestly rather than laundered.
- **Pre-existing, out of scope, noted for a future pass:** the drawer's heading order skips a level (`h2` → `h4`); the catalog's muted gray on wash sits at 4.4:1 against the 4.5 advisory. Both are desktop-inherited and unchanged by this pass.

Known limits carried forward as planned: real-device gestures verified synthetically (one physical iPhone pass still advised); landscape phones unoptimized; tablet deliberately untouched.

---

## First physical-device pass (owner feedback, shipped)

The owner's thumb-test on real hardware surfaced two defects the synthetic pass could not; both fixed in `16478e7`:

- **"Not able to use the back action from detail back to list."** The pushed views were pure in-app state, outside the browser history — so the phone's own exits (edge-swipe back gesture, browser back button) did nothing useful or walked the user off the site. The layers now join history: opening pushes a `{layer}` token, popstate syncs the views to the landed entry, in-app closes (`‹ Index`, Apply) back the entry out so no ghost entries strand, and the URL write-through carries `history.state` across its replaceStates so chaining never wipes the token. Correct mobile-web architecture regardless of which exact control the owner meant — the system gesture and the back bar are now two independent exits through one mechanism.
- **"The row being swiped should move with the swipe."** The panel sliding in over a stationary row read as detached. A new `.mbody` wrapper — `display: contents` on desktop, invisible — is the opaque moving surface on phones, traveling with the finger and revealing the static panel beneath (iOS-Mail-style). Selection and press-feedback paint moved onto the moving surface.

"Rubber band not really noticeable" read as informational; no elasticity engineering added.

Five new tests pin the history loop (open pushes, system back closes, chaining stacks nothing, the back bar leaves no ghost) and the traveling surface: 157 total. Real-browser verification of both gestures end-to-end at 390×844; desktop pixel-unchanged at 1440×900.
