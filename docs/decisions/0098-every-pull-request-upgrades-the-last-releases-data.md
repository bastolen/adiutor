# 0098. Every pull request upgrades the last release's data

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

CI applied the migrations to an empty database only. A migration that fails on rows, such as a new
column that can't be empty, passes there, and so does one that loses data or leaves pages that can't
read what an older version stored. An operator would be the first to notice, and migrations only go
forward: the way back is a backup. Adiutor isn't in use yet, so this is the moment to start.

## Decision

- **CI upgrades the last release's data on every pull request** (`pnpm test:upgrade`,
  `e2e/upgrade/`), and **CI passed** needs it.
- **The last release fills the database itself:** its code is taken from its tag and runs its own
  migrations and development seed. So the data is what that version really stored, and no copy of a
  database has to be kept.
- **Upgraded as the guide says:** `pnpm db:migrate`, then the app starts.
- **Checked on the outcome:** no table has fewer rows, the staff's pages open with the old data, an
  old request shows its reply and file and takes a new reply, two people sign in, the background
  jobs run, and no error was recorded.
- **Only from the last release.** Upgrading over several releases runs the same migrations in the
  same order.

## Consequences

- A migration that removes rows on purpose has to say so, in `MAY_LOSE_ROWS`
  (`e2e/upgrade/prepare.ts`).
- It tests what the last release's seed holds. A feature the seed doesn't cover isn't tested, so a
  new feature's sample data also protects its later upgrades.
- A release's seed must keep working after it's out: it needs its pinned packages, and the sign-in
  values in `scripts/seed-names.ts` stay the same from one release to the next.
- One more job with a build of its own, beside the others, so nobody waits longer for CI.

## Alternatives considered

- **A dump of an old database in the repository.** Quicker to load, but a binary file nobody can
  review, and it has to be made again for every release.
- **Tests per migration.** They check what their writer thought of, and an upgrade fails on what
  nobody did.
- **Running the end-to-end tests on the upgraded database.** They need their own accounts and
  requests, which the seed of an older release doesn't have.
