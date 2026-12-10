# 0070. Graphs on the reports, drawn with Recharts

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The staff's reports (the SLA report, and the hours report of
[decision 0068](0068-reserved-hours-with-a-worked-out-balance.md)) were tables only. A table gives the exact
numbers, the links and what a screen reader reads, but it hides a trend: twelve rows of months don't
show at a glance whether deadlines are slipping or hours run out. Graphs had to keep the pages'
rules: only the code a page needs reaches the browser, the Content Security Policy runs only scripts
with the page's nonce, every colour works in light and dark mode and under a staff Admin's brand
colours, and everything works with the keyboard.

## Decision

How it works is in [Reports and graphs](../reports.md). The choices behind it:

- **A library, not hand-drawn SVG:** [Recharts](https://recharts.github.io/) (MIT), which many large
  open-source React apps use: it draws SVG with React, takes CSS variables as colours and has a
  keyboard layer. The code stays a few small components instead of scales and paths of our own.
- **Only `src/components/ui/charts/` imports it** (`src/client-imports.test.ts`), so only the pages
  with a graph load it. The page prepares and translates everything a reader sees on the server
  (labels, names, every value as text) and the components only draw, so they need no messages.
- **Each graph sits above its table**, which stays: the graph shows the trend, the table the exact
  numbers, the links and the way a screen reader reads the report. A graph is named for screen
  readers and says that the table below has the numbers.
- **Three series colours**, `chart-1` to `chart-3` (blue, orange, magenta), always in that order:
  the most that readers with any kind of colour blindness tell apart in every pair, each 3:1 or more
  on every surface in both modes (`PALETTE_RULES`). A graph of outcomes uses `success` and `danger`.
  Brand colours leave them as they are, as they do the statuses.
- **Calm marks:** no animation, thin bars with a round end, one value axis, a legend for two series
  or more, and a tooltip on hover and on the arrow keys.

## Consequences

- A graph shows at most three series side by side; anything more goes in the table.
- Recharts and its dependencies are pinned and audited like any other package. The three pages with
  a graph (Reports, its Hours tab and a company's SLA tab) load one more script of about 120 KB
  compressed; no other page does.
- A graph is drawn once the page has hydrated, since it needs its width; its space is kept, so
  nothing moves.

## Alternatives considered

- **SVG drawn on the server by hand:** no JavaScript at all, but scales, ticks and the tooltip's
  layer would be ours to write and keep, which is the code a library exists for.
- **Libraries that draw on a canvas** (Chart.js, ECharts): a canvas can't take the CSS variables, so
  dark mode and brand colours would need code to redraw, and it's harder to make accessible.
- **A graph instead of the table:** loses the links and the exact numbers screen reader users rely
  on.
