# Reports and graphs

Back to the [documentation](README.md).

The staff's Reports page adds up what happens in Adiutor, and its graphs show the trend above the
numbers. Why graphs are drawn this way is in
[decision 0070](decisions/0070-graphs-drawn-with-recharts.md).

## The Reports page

`/admin/reports` is for every staff role (`reports:view`). It's in the menu and a dashboard tile
once there is a request (an internal one too) or, while logging time is on, logged time or reserved
hours (`showsReports`); until then the page still opens by its link. Its heading and tabs are the
section's layout (`src/app/(app)/admin/reports/layout.tsx`), always in this order, the first one the
page's own address:

- **Requests** (`/admin/reports`): the requests raised, solved, cancelled and reopened per month, how
  many were open at each month's end, and the same per request type and per company. See
  [the requests report](#the-requests-report). Its address until 0.7.0, `/admin/reports/requests`,
  redirects to it with its query (`redirects` in `next.config.ts`).
- **SLAs** (`/admin/reports/slas`, once there is an SLA, `slasInUse`; not found before): the
  deadlines met and missed per month and per request type, for every company or the one chosen. See [SLAs](slas.md#reports). A company's SLA tab shows the same
  card for that company.
- **Hours** (while logging time is on): the hours reserved and the time logged per month and per
  company, what each company has left, and the CSV files. See
  [the hours report](hours.md#the-hours-report).

Without logging time on, the Hours tab isn't there.

A card that counts per month says in one sentence what it shows, with what a reader needs to read
its numbers right: the period, the time zone, and that a time is a median (the card on a
company's Hours tab leaves the zone out). The rules behind the
numbers (what counts in which month, and what counts for nothing) are in **How this is counted**
under it, closed at first (`HowCounted` in `src/app/(app)/_reports/`, which the cards on a company's
SLA and Hours tabs use too). A change of what's counted changes its rule there, each a message of its
own. A card with one rule only (**Ratings**) says it in its sentence instead.

## The requests report

`/admin/reports` (`src/app/(app)/admin/reports/`) is for the staff only, like every
report (`reports:view`, checked in `getRequestsReport`, `src/server/reports/`); a company never sees
it. It covers this month and the 11 before, by the days of Adiutor's default time zone, and counts:

- **Raised:** requests created in the month (`request.created_at`).
- **Solved** and **Cancelled:** changes of status (`status` entries) from a status that's worked on
  (`ACTIVE_REQUEST_STATUSES`) to Done or to Cancelled.
- **Reopened:** changes from Done or Cancelled back to a status that's worked on.
- **Open at the end:** the requests open at the month's end, from all-time counts: those raised
  before the report's first month, less those closed and plus those reopened before it, then each
  month's counts in turn (`monthTotals` in `src/lib/reports/`).

A change between Done and Cancelled leaves a request closed, so it counts for neither, and the
numbers always add up: open at the end = open at the start + raised + reopened − solved −
cancelled. A duplicate merged into another request is cancelled by the merge, from a status that's
worked on, so it counts as cancelled ([decision 0077](decisions/0077-related-and-merged-requests.md)).
A request counts under its company and the type it has now, so a change of type moves its
counts in every month.

**Company** narrows the report to one company or to the internal requests (`_internal`), and
**Type** to one request type. **Totals** (`REQUESTS_COMPANIES_TABLE`) adds up the 12 months, or the
month chosen in **Month**, per request type and, with every company, per company (sorted by name and
paged), with the internal requests in the table's foot. The numbers aren't links.

**Response and solution times** shows, per month, two medians in clock time (nights, weekends and
closed days count; the SLAs' business hours don't apply here):

- **First response:** from raising a request to the staff's first reply, for requests raised by or
  for someone at a company (`created_by_side = 'company'`), in the month of the reply. The reply is
  the one that meets the response deadline (`STAFF_REPLY` in `src/server/requests/deadlines.ts`), so
  the report and the SLAs never disagree on it. Internal requests have none: the staff raise them.
- **Solution:** from raising a request to the first time it was solved, the change that **Solved**
  counts (from a status that's worked on to Done), in the month of that change; a request that's
  reopened and solved again keeps its first time, and a change from Cancelled to Done isn't a solution.

A median can't be added up from other medians, so the database works out each month's, each
type's and each company's (`percentile_cont(0.5)` in `src/server/reports/times.ts`, the types and
companies in one query with `grouping sets`), and **Totals** shows both for the period too. A month
or a row without a reply or a request done shows a dash, and a gap in the graph's line.

**Ratings** shows, while ratings are on ([decision 0079](decisions/0079-ratings-of-done-requests.md)),
how companies rated their done requests (`readRequestRatings` in `src/server/reports/ratings.ts`,
`ratings` in the report, `null` while they're off): per month, the average stars and how many
ratings, by when each rating was given or last changed (`request_rating.rated_at`, one rating per
request); the same per request type over the 12 months; and the latest ten ratings, with their
comments, who gave them (their name, or their company's once their account is gone) and a link to
the request. **Company** and **Type** narrow it as they do the rest; **Month** doesn't, as the card
has no total for a period. Internal requests are never rated. Its table has no per-company rows:
**Company** gives one company's averages.

Two indexes keep the counts quick (migration 0042): `request_created_idx` on `request(created_at)` and
`request_entry_status_created_idx` on `request_entry(created_at)` for status entries only. The
development seed adds a year of closed requests to count (`scripts/sample-history.ts`).

## The graphs

Each card that counts per month or per company draws its numbers above its table, and the table
stays: it holds the exact numbers, the links and the way a screen reader reads the report.

| Card                                      | Graph                                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SLA report (Reports, a company's SLA tab) | Per month, the deadlines met (`success`) and missed (`danger`) stacked, response and resolution side by side on one scale                                                       |
| Hours, **By month**                       | Per month, the hours reserved (`chart-1`) beside the time logged, counted (`chart-2`) and not counted (`chart-3`) stacked                                                       |
| Hours, **Reserved hours left**            | A bar lying along each company on the page whose bundles have started: what it has left (`chart-1`), or what's over (`danger`), left of zero                                    |
| A company's Hours tab, **By month**       | Per month, the hours reserved (`chart-1`) beside the time counted (`chart-2`) and, for the staff only, not counted (`chart-3`) stacked                                          |
| Requests, **By month**                    | Per month, the requests raised (`chart-1`) beside those closed (`chart-2`, solved and cancelled together), and beside it a line of those open at each month's end (`chart-3`)   |
| Requests, **Response and solution times** | Per month, the median first response (`chart-1`) and solution (`chart-2`) as lines in hours, with a gap for a month without one                                                 |
| Requests, **Ratings**                     | Per month, the average rating (`chart-1`) as a line on a scale of 0 to 5 stars, with a gap for a month without one                                                              |
| A project's Overview, **Workload**        | A bar lying along each person on the page, their open tasks to do (`chart-1`), in progress (`chart-2`) and in review (`chart-3`) stacked ([Projects](projects.md#the-overview)) |

A card draws no graph when there's nothing to draw: no deadline met or missed in the 12 months, no
hours reserved or logged, no company whose bundle has started, no request raised, closed, reopened
or open, no reply or request done to time, no rating, or no open task assigned to anyone who works
on the project.

## How a graph is drawn

- **Components:** `src/components/ui/charts/`, the only files that import Recharts
  (`src/client-imports.test.ts`), so only the pages with a graph load it. `BarChart` draws bars side
  by side or stacked (`ChartSeries.stack`), standing along the months or lying along names
  (`lying`); `LineChart` draws a line per series with a dot on each month, for a level at each
  month's end (the requests open) or a typical time (the medians), and leaves a gap where a point
  has no value, where a bar would be 0; `ChartLegend` names the series; `ChartTooltip` shows a point.
  What they share (the axes' look, the focus outline, the value axis's numbers, waiting for
  hydration) is in `chart-frame.ts`.
- **The server prepares everything:** a card builds the graph's points (`ChartPoint`) with every
  label and value as the reader reads them, so the client components need no messages. `monthPoints`
  turns a report's months into points, the oldest first, labelled in short ("Mar") and named in full
  ("March 2026") in the tooltip; `axisName` cuts a long name short for the axis. Only the value
  axis's numbers are formatted in the browser, in the reader's language (`unit="hour"` writes "6h",
  "6 u", "6 h").
- **Colours:** a series is a theme token, `chart-1`, `chart-2` and `chart-3` in that order, or
  `success` and `danger` for outcomes. The graph uses the theme's variables (`var(--chart-1)`),
  which follow dark mode and brand colours by themselves; `@theme inline` gives Tailwind classes
  only, no `--color-*` variables. The three are the most that readers with any kind of colour
  blindness tell apart in every pair, each 3:1 or more on every surface in both modes
  (`PALETTE_RULES`), so a graph shows at most three series side by side.
- **Marks:** bars at most 24px wide, from zero (which their axis always reaches) with a round end
  away from it, a line of the card's colour between neighbours; lines 2px thick with a dot on each month, their axis starting at zero; a
  hairline grid, one value axis, no animation. Graphs side by side of the same thing share a scale
  (`max`).
- **A legend** sits above a graph of two series or more, once for graphs side by side; a graph of
  one has none, as its heading names it.
- **Keyboard and screen readers:** the graph is named (`aria-label`, ending "The table below has the
  numbers.") and takes focus with Tab; the left and right arrows move through its points and show
  each in the tooltip, which also shows on hover.
- **Size:** an upright graph and a line graph are 240px high, a lying one 32px per name. It's drawn once the page has
  hydrated, since it needs its width; until then its space stays empty, so nothing moves.

## Adding a graph

Build its points on the server with `monthPoints` (or your own `ChartPoint`s), pick its series from
the three colours in order, put a `ChartLegend` above it when it has two series or more, and render
`BarChart` or `LineChart` above the card's table with a name that says what it shows and that the
table below has the numbers. A new kind of graph is a new component in `src/components/ui/charts/`
built the same way, from `chart-frame.ts`. Test the card's graph (its name, its legend, none when there's nothing to draw)
and add a keyboard check for a new kind of graph to `e2e/keyboard.spec.ts`.
