"""Deterministic BeautifulSoup parsers for githits.com directory pages.

No extraction decision is made heuristically at runtime: every rule below is a
fixed, declarative mapping from the site's documented markup to output fields.
Unknown structure is preserved verbatim in `fallback` lists rather than
dropped.

Capture guarantee, stated precisely. Within the four parsed content sections
(overview, features, details, similar) of a detail page, no visible content
can vanish silently:

- each known section is parsed at most once: a repeated section id surfaces
  as `duplicate-section` fallback and never overwrites the first parse;
- every direct child of a section — element or non-whitespace text node — is
  either consumed by identity, is the section's single shape-validated
  heading, or is fallback-retained verbatim;
- the same audit applies inside every container the parser reads: the prose
  div, the features list, the details list and each detail row (a row is
  exactly its dt+dd pair), and the similar grid;
- terminal shapes are validated, not excused wholesale: the first h2 must be
  exactly the section's known label text with no element children;
  p.listing-more must contain exactly one anchor and nothing else visible;
  similar cards are audited against their template (li → exactly one anchor
  → logo+body spans → title/summary/meta → name+badges / category+stars),
  any extra element or visible text surfacing as fallback.

One level up, visible bare text directly inside the article element is
fallback-retained too (its element children are the structural cases
parse_listing handles one by one — breadcrumbs, header, summary, tabs nav,
the sections themselves).

Deliberately outside the guarantee: whole-page chrome (site header, footer,
modals), the article's own header/breadcrumbs/tabs navigation, and the
interiors of leaf elements whose entire visible text is extracted verbatim
(feature bullets, detail values, card names/summaries/categories) — nothing
can hide in text that is fully captured. Card logo spans are template
furniture (an image or a derived aria-hidden initial). Index and category
pages are discovery surfaces and not part of this guarantee.
"""

from __future__ import annotations

import re
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup, Comment, NavigableString, Tag

BASE_URL = "https://githits.com"
INDEX_URL = "https://githits.com/software-factories/"
CATEGORY_PREFIX = "/software-factories/category/"

KNOWN_DETAIL_LABELS = {
    "Website",
    "Company",
    "Headquarters",
    "Category",
    "Source",
    "Repository",
    "License",
    "Commercial offering",
    "Deployment",
    "Topics",
    "Listed",
    "Last verified",
}

KNOWN_SECTION_IDS = {"overview", "features", "details", "similar"}

# the source's exact heading text per section — the first h2 is furniture
# only while it matches this shape exactly
EXPECTED_SECTION_HEADINGS = {
    "overview": "Overview",
    "features": "Features",
    "details": "Details",
    "similar": "Similar software factories",
}


class ListingParseError(Exception):
    """Raised when a detail page has no usable .listing markup."""


def soup(html: bytes | str) -> BeautifulSoup:
    return BeautifulSoup(html, "lxml")


def text_of(tag: Tag | None) -> str:
    if tag is None:
        return ""
    return " ".join(tag.get_text(" ", strip=True).split())


def absolute(href: str, base: str = BASE_URL) -> str:
    return urljoin(base, href)


def rich_text(tag: Tag, base: str = BASE_URL) -> dict:
    """Plain text plus every link's text and destination, in document order."""
    links = []
    for a in tag.find_all("a"):
        href = a.get("href")
        links.append(
            {
                "text": text_of(a),
                "href": absolute(href, base) if href else None,
            }
        )
    return {"text": text_of(tag), "links": links}


def parse_stars(text: str) -> dict:
    """Parse a displayed star count into its honest machine-readable forms.

    The site displays either exact counts ('777 stars', '★ 857') or
    thousand-abbreviated ones ('53.1K stars'). Exact displays fill both
    `stars` and `stars_approximate`; K-displays fill only
    `stars_approximate` (scaled, e.g. 53100) — never `stars`, because the
    exact count is not in the source. `stars_raw` is always the verbatim
    display text.
    """
    result = {"stars": None, "stars_approximate": None, "stars_raw": None}
    stripped = text.strip()
    # K-form first: '1.3K stars' or trailing '16.6K'
    m = re.search(r"(\d+(?:\.\d+)?)\s*K\b", stripped, re.IGNORECASE)
    if m:
        approx = round(float(m.group(1)) * 1000)
        result["stars_approximate"] = approx
        result["stars_raw"] = stripped or None
        return result
    m = re.search(r"([\d][\d,]*)\s*stars?\b", stripped, re.IGNORECASE)
    if not m:
        # card format: star glyph then bare number, e.g. '★ 857'
        m = re.search(r"([\d][\d,]*)\s*$", stripped)
    if m:
        try:
            exact = int(m.group(1).replace(",", ""))
        except ValueError:
            exact = None
        if exact is not None:
            result["stars"] = exact
            result["stars_approximate"] = exact
    result["stars_raw"] = stripped or None
    return result


# ---------------------------------------------------------------------------
# index / category pages
# ---------------------------------------------------------------------------

def parse_topic_chips(page: BeautifulSoup) -> dict:
    """Discover category and topic links from the topic-chips section.

    Categories are links under /software-factories/category/; everything else
    in the section is a topic/filter link. Names exclude the trailing count
    badge; counts are the site's advertised numbers."""
    section = page.select_one('[aria-labelledby="topic-chips-heading"]')
    if section is None:
        raise ListingParseError("no [aria-labelledby=topic-chips-heading] section found")
    categories, topics = [], []
    for a in section.select("a[href]"):
        href = a.get("href", "")
        badge = a.select_one("span")
        count = None
        if badge is not None:
            raw = text_of(badge)
            if raw.isdigit():
                count = int(raw)
        # link text without the count badge
        name = text_of(a)
        if badge is not None:
            badge_text = text_of(badge)
            if name.endswith(badge_text):
                name = name[: -len(badge_text)].strip()
        entry = {
            "name": name,
            "url": absolute(href),
            "advertised_count": count,
        }
        if urlsplit_path(href).startswith(CATEGORY_PREFIX):
            entry["slug"] = urlsplit_path(href).strip("/").split("/")[-1]
            categories.append(entry)
        else:
            query = urlsplit(href).query
            if query:
                entry["filter"] = query
            topics.append(entry)
    return {"categories": categories, "topics": topics}


def urlsplit_path(href: str) -> str:
    return urlsplit(href).path


def parse_card(li: Tag, base: str = BASE_URL) -> dict | None:
    """Parse one li.listing-card-item. Returns None when no card link exists."""
    a = li.select_one("a.listing-card[href]")
    if a is None:
        return None
    card: dict = {"url": absolute(a["href"], base)}
    name = a.select_one(".listing-card-name")
    card["name"] = text_of(name) if name else None
    summary = a.select_one(".listing-card-summary")
    card["summary"] = text_of(summary) if summary else None
    logo = a.select_one(".listing-logo img[src]")
    card["logo_url"] = absolute(logo["src"], base) if logo else None
    badges = [text_of(b) for b in a.select(".listing-card-badge")]
    card["badges"] = [b for b in badges if b]
    meta = a.select_one(".listing-card-meta")
    category = None
    stars = {"stars": None, "stars_approximate": None, "stars_raw": None}
    if meta is not None:
        for span in meta.find_all("span", recursive=False):
            classes = span.get("class") or []
            if "listing-card-stars" in classes:
                stars = parse_stars(text_of(span))
            elif not classes and category is None:
                category = text_of(span)
    card["category"] = category
    card.update(stars)
    # machine-readable data attributes exist on homepage results-grid items
    data = {}
    for attr in ("name", "category", "tags", "oss", "added"):
        if li.has_attr(f"data-{attr}"):
            data[attr] = li[f"data-{attr}"]
    for flag in ("deployment", "featured"):
        if li.has_attr(f"data-{flag}"):
            data[flag] = True
    if data:
        if "added" in data and str(data["added"]).isdigit():
            data["added_ms"] = int(data["added"])
        card["data"] = data
    return card


def parse_cards(page: BeautifulSoup, base: str = BASE_URL) -> list[dict]:
    cards = []
    for li in page.select("li.listing-card-item"):
        card = parse_card(li, base)
        if card is not None:
            cards.append(card)
    return cards


def parse_results_grid(page: BeautifulSoup) -> list[dict]:
    """The homepage's directory-wide inventory lives in [data-directory-grid]."""
    grid = page.select_one("[data-directory-grid]")
    if grid is None:
        return []
    cards = []
    for li in grid.select("li.listing-card-item"):
        card = parse_card(li)
        if card is not None:
            cards.append(card)
    return cards


# ---------------------------------------------------------------------------
# detail pages
# ---------------------------------------------------------------------------

def parse_listing(html: bytes | str, page_url: str) -> dict:
    page = soup(html)
    article = page.select_one("article.listing")
    if article is None:
        article = page.select_one(".listing")
    if article is None or not isinstance(article, Tag):
        raise ListingParseError(f"no .listing element in {page_url}")

    record: dict = {}
    fallback: list[dict] = []

    # -- breadcrumbs ------------------------------------------------------
    crumbs = []
    nav = article.select_one("nav.breadcrumbs")
    if nav is not None:
        for li in nav.select("ol li"):
            a = li.select_one("a[href]")
            crumbs.append(
                {
                    "text": text_of(li),
                    "url": absolute(a["href"]) if a else None,
                    "current": li.has_attr("aria-current"),
                }
            )
    record["breadcrumbs"] = crumbs

    # -- header: identity, logo, byline, actions ---------------------------
    header = article.select_one("header.listing-header")
    if header is not None:
        h1 = header.select_one("h1")
        record["name"] = text_of(h1) if h1 else None
        logo = header.select_one(".listing-logo img[src]")
        record["logo_url"] = absolute(logo["src"]) if logo else None
        byline = header.select_one(".listing-byline")
        record["byline"] = parse_byline(byline) if byline else None
        actions = []
        for a in header.select(".listing-actions a[href]"):
            href = absolute(a["href"])
            host = urlsplit(href).netloc
            actions.append(
                {
                    "text": text_of(a),
                    "url": href,
                    "external": a.get("target") == "_blank" or host not in ("", "githits.com"),
                    "rel": a.get("rel"),
                }
            )
        record["actions"] = actions
    else:
        record["name"] = None
        record["logo_url"] = None
        record["byline"] = None
        record["actions"] = []
        fallback.append(fallback_entry("missing-header", header))

    summary = article.select_one("p.listing-summary")
    record["summary"] = text_of(summary) if summary else None

    # -- sections -----------------------------------------------------------
    sections: dict = {}
    seen_section_ids = []
    for element in article.children:
        if isinstance(element, Comment):
            continue
        if isinstance(element, NavigableString):
            if str(element).strip():
                fallback.append(fallback_text_entry("unexpected-text", str(element)))
            continue
        if not isinstance(element, Tag):
            continue
        if element.name == "section":
            sid = element.get("id") or ""
            seen_section_ids.append(sid)
            # a repeated section must never overwrite the first parse —
            # the overwrite itself would be a silent drop of real content
            if sid in sections:
                fallback.append(fallback_entry("duplicate-section", element))
            elif sid == "overview":
                sections["overview"] = parse_overview(element, fallback)
            elif sid == "features":
                sections["features"] = parse_features(element, fallback)
            elif sid == "details":
                sections["details"] = parse_details(element, fallback)
            elif sid == "similar":
                sections["similar"] = parse_similar(element, fallback)
            else:
                fallback.append(fallback_entry("unknown-section", element))
        elif element.name in ("nav", "header"):
            continue  # handled above; listing-tabs nav is on-page navigation only
        elif element.name == "p" and "listing-summary" in (element.get("class") or []):
            continue
        else:
            fallback.append(fallback_entry("unexpected-element", element))

    record["sections"] = sections
    record["section_order"] = seen_section_ids
    record["fallback"] = fallback
    return record


def parse_byline(byline: Tag) -> dict:
    category = None
    a = byline.select_one("a[href]")
    if a is not None:
        category = {"text": text_of(a), "url": absolute(a["href"])}
    badges = [text_of(b) for b in byline.select(".listing-badge")]
    return {
        "text": text_of(byline),
        "category": category,
        "badges": [b for b in badges if b],
    }


def fallback_text_entry(kind: str, text: str) -> dict:
    """Structured retention of a visible bare text node — not an element,
    but renderable content all the same."""
    return {
        "type": kind,
        "tag": None,
        "id": None,
        "classes": None,
        "heading": None,
        "text": " ".join(text.split()),
        "html": text,
    }


def audit_leftovers(parent: Tag, consumed: list[Tag], fallback: list, scope: str) -> None:
    """Fallback-retain every direct child of `parent` — element or visible
    text — that the parser did not consume by identity. Whitespace-only
    text is formatting; comments are not visible content."""
    for child in parent.children:
        if isinstance(child, Comment):
            continue
        if isinstance(child, NavigableString):
            if str(child).strip():
                fallback.append(fallback_text_entry(f"unexpected-{scope}-text", str(child)))
            continue
        if any(child is node for node in consumed):
            continue
        fallback.append(fallback_entry(f"unexpected-{scope}-element", child))


def expect_only_consumed_children(section: Tag, consumed: list[Tag], fallback: list) -> None:
    """Close the section-level blind spot: every direct child of a parsed
    section — element or visible text — must either be an element the
    section's parser consumed (by identity) or the section's first h2
    heading, itself shape-validated rather than excused wholesale. Anything
    else is retained verbatim in the fallback list, so unknown structure
    can never drop silently even when it sits beside a known container
    rather than inside it."""
    sid = section.get("id") or "section"
    consumed = list(consumed)
    heading = section.find("h2", recursive=False)
    if heading is not None:
        audit_section_heading(heading, sid, fallback)
        consumed.append(heading)
    audit_leftovers(section, consumed, fallback, sid)


def audit_section_heading(h2: Tag, sid: str, fallback: list) -> None:
    """The first h2 counts as the section's heading furniture only when it
    is exactly the source's known label text with no element children —
    content smuggled inside it is unexpected structure, retained verbatim."""
    expected = EXPECTED_SECTION_HEADINGS.get(sid)
    has_element_children = any(True for _ in h2.find_all(recursive=False))
    if has_element_children or (expected is not None and text_of(h2) != expected):
        fallback.append(fallback_entry(f"unexpected-{sid}-element", h2))


def parse_audience(p: Tag) -> dict:
    """The audience line without its label. The label is stripped only when
    a leading <strong>'s normalized text is exactly 'Who it is for:' — any
    drift keeps the full original text rather than silently deleting
    content. Stripping works on a reparsed copy, so the source tree stays
    verbatim for fallback serialization. Links survive verbatim."""
    first_tag = next((c for c in p.children if isinstance(c, Tag)), None)
    is_label = (
        first_tag is not None
        and first_tag.name == "strong"
        and " ".join(first_tag.get_text().split()) == "Who it is for:"
    )
    if not is_label:
        return rich_text(p)
    work = soup(str(p)).select_one("p.listing-audience")
    if work is None:
        return rich_text(p)
    label_copy = next((c for c in work.children if isinstance(c, Tag)), None)
    if label_copy is not None and label_copy.name == "strong":
        label_copy.extract()
    return rich_text(work)


def parse_overview(section: Tag, fallback: list) -> dict:
    consumed: list[Tag] = []
    paragraphs = []
    audience = None
    prose = section.select_one(".listing-prose")
    if prose is not None:
        consumed.append(prose)
        for child in prose.children:
            if isinstance(child, Comment):
                continue
            if isinstance(child, NavigableString):
                if str(child).strip():
                    fallback.append(fallback_text_entry("unexpected-overview-text", str(child)))
                continue
            classes = child.get("class") or []
            # an audience element inside the prose container is misplaced
            # markup, not a paragraph — it must surface, not double-count
            if child.name == "p" and "listing-audience" not in classes:
                paragraphs.append(rich_text(child))
            else:
                fallback.append(fallback_entry("unexpected-overview-element", child))
    # the audience line is recognized only as a direct child of the
    # section — the source's invariant shape; anywhere else it is fallback
    for child in section.find_all(recursive=False):
        classes = child.get("class") or []
        if child.name == "p" and "listing-audience" in classes:
            consumed.append(child)
            audience = parse_audience(child)
            break
    expect_only_consumed_children(section, consumed, fallback)
    return {"paragraphs": paragraphs, "audience": audience}


def parse_features(section: Tag, fallback: list) -> dict:
    consumed: list[Tag] = []
    items = []
    ul = section.select_one("ul.listing-features")
    if ul is not None:
        consumed.append(ul)
        for child in ul.children:
            if isinstance(child, Comment):
                continue
            if isinstance(child, NavigableString):
                if str(child).strip():
                    fallback.append(fallback_text_entry("unexpected-features-text", str(child)))
                continue
            if child.name == "li":
                items.append(rich_text(child))
            else:
                fallback.append(fallback_entry("unexpected-features-element", child))
    expect_only_consumed_children(section, consumed, fallback)
    return {"items": items}


def parse_details(section: Tag, fallback: list) -> dict:
    consumed: list[Tag] = []
    entries = []
    dl = section.select_one("dl.listing-details")
    if dl is not None:
        consumed.append(dl)
        for div in dl.children:
            if isinstance(div, Comment):
                continue
            if isinstance(div, NavigableString):
                if str(div).strip():
                    fallback.append(fallback_text_entry("unexpected-details-text", str(div)))
                continue
            if div.name != "div":
                fallback.append(fallback_entry("unexpected-details-element", div))
                continue
            dt = div.select_one("dt")
            dd = div.select_one("dd")
            if dt is None or dd is None:
                fallback.append(fallback_entry("malformed-detail-row", div))
                continue
            # the row is exactly its dt+dd pair: any further child — element
            # or visible text — is structure the extraction would drop
            audit_leftovers(div, [dt, dd], fallback, "details")
            label = text_of(dt)
            entry = {
                "label": label,
                "text": text_of(dd),
                "links": rich_text(dd)["links"],
            }
            if label not in KNOWN_DETAIL_LABELS:
                entry["unrecognized_label"] = True
            repos = dd.select_one("ul.listing-repositories")
            if repos is not None:
                entry["repositories"] = [parse_repo(li) for li in repos.find_all("li", recursive=False)]
            tags = dd.select_one("ul.listing-tags")
            if tags is not None:
                entry["topics"] = [
                    {"text": text_of(a), "url": absolute(a["href"])}
                    for a in tags.select("a[href]")
                ]
            time_el = dd.select_one("time")
            if time_el is not None:
                entry["time"] = {
                    "text": text_of(time_el),
                    "datetime": time_el.get("datetime"),
                }
            entries.append(entry)
    expect_only_consumed_children(section, consumed, fallback)
    return {"entries": entries}


def parse_repo(li: Tag) -> dict:
    a = li.select_one("a[href]")
    muted = li.select_one(".listing-muted")
    stars = {"stars": None, "stars_approximate": None, "stars_raw": None}
    if muted is not None:
        stars = parse_stars(text_of(muted))
    return {
        "url": absolute(a["href"]) if a else None,
        "text": text_of(a) if a else None,
        **stars,
    }


def parse_similar(section: Tag, fallback: list) -> dict:
    consumed: list[Tag] = []
    grid = section.select_one("ul.listing-grid")
    cards = []
    if grid is not None:
        consumed.append(grid)
        for child in grid.children:
            if isinstance(child, Comment):
                continue
            if isinstance(child, NavigableString):
                if str(child).strip():
                    fallback.append(fallback_text_entry("unexpected-similar-text", str(child)))
                continue
            card = parse_card(child) if child.name == "li" else None
            if card is not None:
                cards.append(card)
                audit_card(child, fallback)
            else:
                fallback.append(fallback_entry("unexpected-similar-element", child))
    more_p = section.select_one("p.listing-more")
    more = more_p.select_one("a[href]") if more_p is not None else None
    if more_p is not None:
        consumed.append(more_p)
        # the more paragraph is exactly its single anchor: loose text or a
        # second anchor would vanish behind the first one's extraction
        audit_leftovers(more_p, [more] if more is not None else [], fallback, "similar")
    expect_only_consumed_children(section, consumed, fallback)
    return {
        "cards": cards,
        "more_link": {"text": text_of(more), "url": absolute(more["href"])} if more else None,
    }


def audit_card(li: Tag, fallback: list) -> None:
    """Audit a parsed similar/card li against the exact card template —
    li carries exactly one anchor; the anchor exactly the logo and body
    spans; the body exactly title/summary/meta; the title exactly the name
    heading plus badges; the meta exactly one classless category span and
    at most one stars span. Any extra element or visible text is
    fallback-retained. Leaf spans whose full text is extracted (name,
    summary, category, badges, stars) and the logo furniture span are
    terminal — their interiors cannot hide visible content."""
    a = li.select_one("a.listing-card[href]")
    audit_leftovers(li, [a] if a is not None else [], fallback, "similar")
    if a is None:
        return
    logo = a.select_one(".listing-logo")
    body = a.select_one(".listing-card-body")
    audit_leftovers(a, [x for x in (logo, body) if x is not None], fallback, "similar")
    if body is None:
        return
    title = body.select_one(".listing-card-title")
    summary = body.select_one(".listing-card-summary")
    meta = body.select_one(".listing-card-meta")
    audit_leftovers(body, [x for x in (title, summary, meta) if x is not None], fallback, "similar")
    if title is not None:
        name = title.select_one(".listing-card-name")
        consumed_title = [x for x in [name, *title.select(".listing-card-badge")] if x is not None]
        audit_leftovers(title, consumed_title, fallback, "similar")
    if meta is not None:
        consumed_meta: list[Tag] = []
        category_done = False
        stars_done = False
        for span in meta.find_all("span", recursive=False):
            classes = span.get("class") or []
            if not classes and not category_done:
                category_done = True
                consumed_meta.append(span)
            elif "listing-card-stars" in classes and not stars_done:
                stars_done = True
                consumed_meta.append(span)
        audit_leftovers(meta, consumed_meta, fallback, "similar")


def fallback_entry(kind: str, element: Tag | None) -> dict:
    """Structured retention of markup this parser does not understand."""
    if element is None:
        return {"type": kind, "text": None, "html": None}
    heading = None
    for level in ("h2", "h3", "h4"):
        h = element.select_one(level)
        if h is not None:
            heading = text_of(h)
            break
    return {
        "type": kind,
        "tag": element.name,
        "id": element.get("id"),
        "classes": element.get("class"),
        "heading": heading,
        "text": text_of(element),
        "html": str(element),
    }
