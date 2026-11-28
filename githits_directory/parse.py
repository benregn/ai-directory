"""Deterministic BeautifulSoup parsers for githits.com directory pages.

No extraction decision is made heuristically at runtime: every rule below is a
fixed, declarative mapping from the site's documented markup to output fields.
Unknown structure is preserved verbatim in `fallback` lists rather than
dropped.

Capture guarantee, stated precisely. Within the four parsed content sections
(overview, features, details, similar) of a detail page, no visible TEXT —
and no embedded media element — can vanish silently. The guarantee covers
exactly these levels:

- section uniqueness: a repeated section id surfaces as `duplicate-section`
  fallback and never overwrites the first parse;
- every direct child of a section — element or non-whitespace text node —
  is either consumed by identity, is the section's single shape-validated
  heading, or is fallback-retained verbatim; visible bare text directly
  inside the article element is likewise retained;
- container interiors: the prose div, the features list, the details list
  and each detail row (a row is exactly its dt+dd pair), and the similar
  grid — same audit, elements and text;
- terminal shapes are validated, not excused wholesale: the first h2 must
  be exactly the section's known label text with no element children;
  p.listing-more must contain exactly one anchor and nothing else visible;
- similar cards are walked once, extraction and audit in the same traversal
  so they cannot disagree: the anchor must be a direct child of the li;
  logo then body is required in order inside the anchor; title, summary,
  meta is required in order inside the body (violations surface as
  `malformed-similar-card`); every field comes only from its template
  position — the name only from the classed listing-card-name heading as a
  direct child of the title container (h3 in detail and index cards, h2 in
  category cards: the heading level is page context, the class is the
  template identity), badges only from direct children of the title,
  summary/category/stars only from their own containers, the logo URL only
  from the validated logo child — exactly one image or the initials span;
  a logo with neither surfaces as `malformed-similar-card`. Field-class
  markup anywhere else cannot contaminate extraction, and every leftover
  element or visible text node at every level surfaces;
- embedded media — only these elements: img, video, audio, iframe, picture,
  source — inside any whole-text leaf or terminal position (overview
  paragraphs, the audience line, feature bullets, detail labels and values,
  card text spans, the more-link anchor, the logo initials) surfaces: text
  extraction cannot capture media, so media would otherwise be visible
  content with no trace anywhere.

Deliberately outside the guarantee:

- whole-page chrome (site header, footer, modals) and the article's own
  header/breadcrumbs/tabs navigation — the guarantee covers the four
  content sections, not the page frame;
- attribute-level drift: attributes are not content, so class, data-* or
  style changes on accepted nodes produce no fallback. This includes
  visibility-affecting attributes (hidden, inline display CSS): extraction
  trusts markup structure, not presentation state — content hidden by an
  attribute is still extracted, and the guarantee is about capture, not
  about what a browser would paint;
- decorative inline SVG: the template's own icons (feature checkmarks, the
  more-link arrow) share one markup shape with hypothetical content-bearing
  SVGs, so SVG is treated as furniture — a content SVG would not be
  detected. Embedded media elements ARE audited, as above;
- structure inside whole-text leaves beyond media: inside overview
  paragraphs, feature bullets, detail values, card name/summary/category/
  badge/stars spans and the audience line, every character of visible text
  is captured, so no text can hide — but formatting markup inside them (an
  em, a nested span) is flattened into that text without positional audit;
- the more-link anchor's interior: its href and current anchor text are
  extracted and its media audited; the svg icon is furniture. Interior
  text drift there is captured in the extracted text but not separately
  positionally audited — the generated label ("All agent orchestration"
  and its siblings) is template chrome, not content. The logo initials
  interior is likewise decorative furniture — derived letters duplicating
  the card name, extracted nowhere — with its media audited;
- index and category pages: discovery surfaces. parse_card serves them
  without the audit walk. What is known about their templates: discovery
  cards carry a compare-button sibling in the item element, and category
  cards additionally use h2 name headings where detail and index cards
  use h3.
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


# embedded media is visible content that text extraction cannot capture.
# inline svg is the template's own decorative iconography (feature checkmarks,
# the more-link arrow) and is not audited: content and icons share one markup
# shape, so that is a documented boundary rather than a detectable drift
MEDIA_TAGS = ("img", "video", "audio", "iframe", "picture", "source")


def audit_leaf_media(leaf: Tag, fallback: list, kind: str) -> None:
    """Surface embedded media inside a whole-text leaf: the leaf's text is
    fully captured, but an image or video inside it would be visible content
    with no trace anywhere in the extraction."""
    for media in leaf.find_all(list(MEDIA_TAGS)):
        fallback.append(fallback_entry(kind, media))


def classes_of(tag: Tag) -> list:
    return tag.get("class") or []


def parse_card(li: Tag, base: str = BASE_URL, fallback: list | None = None) -> dict | None:
    """Parse one li.listing-card-item. Every field comes from its template
    position, never a recursive search of the whole card: the anchor is a
    direct child of the li; the logo and body spans are direct children of
    the anchor; the name and badges are direct children of the title
    container; summary, category and stars come only from their own
    containers; the logo URL only from the validated logo child. Returns
    None when no card anchor exists as a direct child of the li.

    When `fallback` is passed (detail-page similar sections), the same walk
    audits what it extracts: required pieces and their order in the anchor
    and the body, and every leftover element or visible text node at every
    level — extraction and audit can never drift apart because they are one
    traversal."""
    auditing = fallback is not None

    a = None
    for child in li.children:
        if (
            isinstance(child, Tag)
            and child.name == "a"
            and child.get("href")
            and "listing-card" in classes_of(child)
        ):
            a = child
            break
    if a is None:
        return None
    card: dict = {"url": absolute(a["href"], base)}
    if auditing:
        audit_leftovers(li, [a], fallback, "similar")

    # -- anchor interior: exactly logo span then body span -------------------
    logo = None
    body = None
    encountered: list[str] = []
    for child in a.children:
        if not isinstance(child, Tag):
            continue
        classes = classes_of(child)
        if child.name == "span" and "listing-logo" in classes and logo is None:
            logo = child
            encountered.append("logo")
        elif child.name == "span" and "listing-card-body" in classes and body is None:
            body = child
            encountered.append("body")
    if auditing:
        audit_leftovers(a, [x for x in (logo, body) if x is not None], fallback, "similar")
        if encountered != ["logo", "body"]:
            fallback.append(fallback_entry("malformed-similar-card", a))

    # -- logo: exactly one image or the derived initials furniture ------------
    logo_url = None
    if logo is not None:
        logo_child = None
        for child in logo.children:
            if not isinstance(child, Tag):
                continue
            classes = classes_of(child)
            if (child.name == "img" and child.get("src")) or (
                child.name == "span" and "listing-logo-initials" in classes
            ):
                if logo_child is None:
                    logo_child = child
        if logo_child is not None and logo_child.name == "img":
            logo_url = absolute(logo_child["src"], base)
        if auditing:
            # exactly one image or the initials span: an empty logo, or one
            # whose only content is neither, is malformed template shape
            if logo_child is None:
                fallback.append(fallback_entry("malformed-similar-card", logo))
            elif logo_child.name == "span":
                # the initials interior is decorative furniture — derived
                # letters duplicating the card name — but media inside it
                # would be real visible content, not furniture
                audit_leaf_media(logo_child, fallback, "unexpected-similar-element")
            audit_leftovers(logo, [logo_child] if logo_child is not None else [], fallback, "similar")
    card["logo_url"] = logo_url

    # -- body interior: exactly title, summary, meta in order ----------------
    card["name"] = None
    card["summary"] = None
    card["badges"] = []
    category = None
    stars = {"stars": None, "stars_approximate": None, "stars_raw": None}
    if body is not None:
        title = summary_el = meta = None
        body_encountered: list[str] = []
        for child in body.children:
            if not isinstance(child, Tag):
                continue
            classes = classes_of(child)
            if child.name == "span" and "listing-card-title" in classes and title is None:
                title = child
                body_encountered.append("title")
            elif child.name == "span" and "listing-card-summary" in classes and summary_el is None:
                summary_el = child
                body_encountered.append("summary")
            elif child.name == "span" and "listing-card-meta" in classes and meta is None:
                meta = child
                body_encountered.append("meta")
        if auditing:
            audit_leftovers(body, [x for x in (title, summary_el, meta) if x is not None], fallback, "similar")
            if body_encountered != ["title", "summary", "meta"]:
                fallback.append(fallback_entry("malformed-similar-card", body))

        if title is not None:
            consumed_title: list[Tag] = []
            for child in title.children:
                if not isinstance(child, Tag):
                    continue
                classes = classes_of(child)
                # the heading level is incidental context, not template
                # shape: detail and index cards use h3, category cards h2 —
                # the class is what makes it the name
                if child.name in ("h2", "h3") and "listing-card-name" in classes and card["name"] is None:
                    card["name"] = text_of(child)
                    consumed_title.append(child)
                    if auditing:
                        audit_leaf_media(child, fallback, "unexpected-similar-element")
                elif child.name == "span" and "listing-card-badge" in classes:
                    badge_text = text_of(child)
                    if badge_text:
                        card["badges"].append(badge_text)
                    consumed_title.append(child)
                    if auditing:
                        audit_leaf_media(child, fallback, "unexpected-similar-element")
            if auditing:
                audit_leftovers(title, consumed_title, fallback, "similar")

        if summary_el is not None:
            card["summary"] = text_of(summary_el)
            if auditing:
                audit_leaf_media(summary_el, fallback, "unexpected-similar-element")

        if meta is not None:
            consumed_meta: list[Tag] = []
            category_done = False
            stars_done = False
            for span in meta.find_all("span", recursive=False):
                classes = classes_of(span)
                if not classes and not category_done:
                    category_done = True
                    category = text_of(span)
                    consumed_meta.append(span)
                    if auditing:
                        audit_leaf_media(span, fallback, "unexpected-similar-element")
                elif "listing-card-stars" in classes and not stars_done:
                    stars_done = True
                    stars = parse_stars(text_of(span))
                    consumed_meta.append(span)
                    if auditing:
                        audit_leaf_media(span, fallback, "unexpected-similar-element")
            if auditing:
                audit_leftovers(meta, consumed_meta, fallback, "similar")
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
                audit_leaf_media(child, fallback, "unexpected-overview-element")
            else:
                fallback.append(fallback_entry("unexpected-overview-element", child))
    # the audience line is recognized only as a direct child of the
    # section — the source's invariant shape; anywhere else it is fallback
    for child in section.find_all(recursive=False):
        classes = child.get("class") or []
        if child.name == "p" and "listing-audience" in classes:
            consumed.append(child)
            audience = parse_audience(child)
            audit_leaf_media(child, fallback, "unexpected-overview-element")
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
                audit_leaf_media(child, fallback, "unexpected-features-element")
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
            audit_leaf_media(dt, fallback, "unexpected-details-element")
            audit_leaf_media(dd, fallback, "unexpected-details-element")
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
            card = parse_card(child, fallback=fallback) if child.name == "li" else None
            if card is not None:
                cards.append(card)
            else:
                fallback.append(fallback_entry("unexpected-similar-element", child))
    more_p = section.select_one("p.listing-more")
    more = more_p.select_one("a[href]") if more_p is not None else None
    if more_p is not None:
        consumed.append(more_p)
        # the more paragraph is exactly its single anchor: loose text or a
        # second anchor would vanish behind the first one's extraction
        audit_leftovers(more_p, [more] if more is not None else [], fallback, "similar")
        if more is not None:
            # the anchor already carries a decorative svg icon today — if the
            # site ever swaps that for an image it must surface, not vanish
            audit_leaf_media(more, fallback, "unexpected-similar-element")
    expect_only_consumed_children(section, consumed, fallback)
    return {
        "cards": cards,
        "more_link": {"text": text_of(more), "url": absolute(more["href"])} if more else None,
    }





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
