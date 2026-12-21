# 0097. A guided setup in steps

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

`/setup` was one form: the name users see, the default language and the first Admin's account. After
it the Admin landed on the Security page, and from there had to find every other setting alone, with
nothing to say which ones a new installation needs. Someone who left halfway had no way to see what
was still to do.

## Decision

- **The setup is a series of pages under `/setup`,** listed in one place (`SETUP_STEPS` in
  `src/lib/setup/`) that the step list, "Step 1 of 3" and the dashboard's notice follow. The first
  three are required: the account (`/setup`), two-step verification (`/setup/security`) and the
  basics (`/setup/basics`: the name, languages, time zone and time format). Later steps can be
  skipped, or continued with their defaults, which makes them done; once something in one is set,
  there's nothing left to skip.
- **Only the first step is public,** and only on a fresh install, as before. There's no setup code:
  whoever reaches a new installation first can claim it. The other steps need the Admin's session, so
  they are protected by the proxy like any page, and an Admin who signs in on another browser goes on
  where they were.
- **What's done is stored in a setting only where nothing else says it.** `setup.guide` holds the
  basics (and later the optional steps) and when the setup was finished. The account and its two-step
  verification are read from the account each time, through the MFA rules, so the setup can't call an
  account protected when it isn't.
- **`getActor()` sends a staff Admin to the required step that's missing,** after the step-up page and
  in place of the Security page while the basics are missing. A page can't forget it.
- **No guided setup means no redirect.** An installation set up before this one has no `setup.guide`,
  and neither has one whose existing account was made Admin from the command line. A new account made
  with `pnpm setup:platform` starts with the basics done, since the command took them.
- **The way back in stays.** Until the setup is finished or an Admin dismisses it for themselves
  (`user.setup_notice_dismissed_at`), the dashboard names the steps left. "Setup guide" on the
  Settings pages opens the setup at any time, on every installation.
- **The steps are the app's own screens.** The security step shows the Security page's cards, and the
  basics share their fields and their writes with Settings, so there's one form and one rule for each
  setting.

Details: [First run](../companies-and-roles.md#first-run) and
[Steps](../design.md#steps).

## Consequences

- Every request of a staff Admin reads one more setting.
- The Admin's account is made before the staff have a name, so until the basics are saved every page
  says "Adiutor", and so does the label of a passkey added in the second step (labels never change
  later, see [MFA](../mfa.md#how-authenticator-entries-and-passkeys-are-labelled)).
- The default language is chosen after the first page was read. The first time the basics are saved,
  the built-in request types nobody changed get their names in it, and an Admin who was reading
  another language keeps that one as their own.
- Two people can fill in the first step at once. The second is told that someone else was first, with
  the way to sign in, instead of a form that can't work.

## Alternatives considered

- **A setup code printed in the server's log:** it would stop a stranger who finds a new installation
  first, but everyone would have to find the log before their first screen. Setting up before sharing
  the address, or from the command line, does the same.
- **One long form:** it can't include two-step verification, which needs the account to exist, and it
  asks everything before showing anything.
- **A checklist on the dashboard only:** nothing would then be required beyond the account, and the
  settings' own pages would have to explain which parts matter on the first day.
- **Storing every step as done:** the list would keep saying "Done" for two-step verification after
  the account lost it.
