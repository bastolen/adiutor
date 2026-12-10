# 0069. What companies see of their time and prepaid hours

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

With time logged on requests ([decision 0066](0066-time-logged-on-requests.md)) and prepaid hours
in bundles ([decision 0068](0068-prepaid-hours-with-a-worked-out-balance.md)), only the staff see
them. A company that bought hours wants to know what they went to, but the staff also log time a
company never pays for, and time from before it bought hours would surprise it.

## Decision

How it works is in [Logged time and prepaid hours](../hours.md#what-a-company-sees). The choices
behind it:

- **Only once the company has a bundle,** and then only time from its first bundle's first day
  that counts, or that whoever logs or corrects it chose to **Show to** the company
  (`request_time.shown`, which time that counts never has). That time shows as typed, marked
  "Not counted", outside the total. An installation that only logs time for itself shows
  companies nothing.
- **One condition says it:** `seenByCompany` (`src/server/hours/company-time.ts`), in every
  query that reads time for someone at the company (the Time card, the Hours tab, who they may
  mention, as they may mention the staff who replied), with a pure mirror (`src/lib/hours/seen.ts`)
  for the bundle dialog, which says how many more entries a first day in the past shows.
- **Everyone at the company** sees, on a request, the day, who worked it, what it counts as, what
  was done, and how much is taken off the prepaid hours; never the time as typed of time that
  counts, the rounding, the versions or the balance.
- **A company's Admin** also gets its Hours tab (`hours:view`): the balance, the bundles that
  aren't removed with their references, and the time it sees; never a note, a removed bundle or
  how bundles changed. Clients and Watchers get no Hours tab.
- **Staff-only data is decided with `requests:view-internal`,** never `hours:view`, which a
  company's Admin now has too.

## Consequences

- A bundle with a first day in the past shows the company the time since that day, and upgrading
  shows companies that already have a bundle the time logged since its first day.
- A new screen that shows time to a company uses `seenByCompany` and leaves the staff's details
  out in its service.

## Alternatives considered

- **All the time on a company's requests:** time that doesn't count, or from before any hours
  were bought, would confuse more than it explains.
- **A switch per company:** more to set up; a company that bought hours is the one that wants to
  see them.
- **The Hours tab for everyone at the company:** what was bought is the Admins' business, as the
  members are.
