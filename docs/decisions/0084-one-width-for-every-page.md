# 0084. One width for every page

- **Status:** Accepted
- **Date:** 2026-12-14
- **Supersedes:** [0042](0042-wider-pages-for-lists-of-requests-and-people.md)

## Context

[Decision 0042](0042-wider-pages-for-lists-of-requests-and-people.md) let the lists of requests and
people, the boards, a company's pages and Settings grow to 1200px of content on a wide screen, and
kept every other page at 944px. With the account pages at 768px and the forms at 896px and 672px,
there were five widths. On a wide screen the heading and the tabs moved by about 128px from one
page to the next, and most of the pages people use every day were wide already.

## Decision

How it looks is in [Layout and error pages](../design.md#layout-and-error-pages) ("Layout").

- **Every signed-in page has the same column,** up to 1200px of content, which it has from 1536px
  of screen. The app's layout sets it; no page or section chooses a width of its own.
- **A card fills the column,** and so do tables, rows of settings and boards.
- **Text stops at 75ch,** about 95 characters of our font (`ch` is the width of a "0"):
  descriptions, notes and messages (`readableWidth`), so a line never runs across a whole card.
- **A form stops at its own width,** against the column's left edge: the card of a form that has a
  page to itself, or the fields of a form in a wider card.
- **More columns from 1536px (`2xl`)** are open to every table.

## Consequences

- Going from page to page, the heading and the tabs stay in one place.
- On a wide screen a short table or a page of details has more empty space in its rows.
- A new page needs no choice of width, and a new form needs its own maximum.
- `e2e/layout.spec.ts` checks that pages share their place and width, and `e2e/tables.spec.ts` every
  table from 640 to 1920px.

## Alternatives considered

- **Keeping 0042:** each page had the room it uses, but the content kept moving between pages.
- **The usual width everywhere:** lists would wrap their titles again, and a board would hide lanes
  that fit.
- **No maximum at all:** on a large monitor the rows' buttons would be far from what they change.
