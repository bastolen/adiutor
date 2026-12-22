# Documentation

The [README](../README.md) covers what Adiutor is and how to get it running. These pages go into
detail, one topic each.

## Working on Adiutor

- [Local development](development.md): the first run, test accounts, starting over and every
  script.
- [Where the code lives](project-structure.md): the folders of the repository and what belongs in
  each.
- [Testing](testing.md): unit, integration and end-to-end tests.
- [Code style and tooling](code-style.md): ESLint, Prettier, Stylelint, JSDoc, the editor setup
  and the Git hooks.
- [CI, releases and dependencies](ci-and-releases.md): what CI checks, protecting `main`, security
  advisories, pinned actions, releases, versions and the published Docker image, and dependency
  updates.
- [The website and the guide](../sites/README.md): adiutor.dev and the guide at docs.adiutor.dev,
  a workspace of their own in `sites/`: building, previewing with the real headers, the checks,
  the Content Security Policy and publishing.

## How it works

- [Companies, users and roles](companies-and-roles.md): roles and permissions, the staff screens,
  accounts and invitations.
- [Requests](requests.md): what a request is, its statuses, types and priorities, numbers and
  their prefix, text, who may do what, and the pages.
- [Projects](projects.md): projects beside requests, turning them on, their keys, who may do what,
  the staff members, companies and levels, the lead, what people see, their tasks with the people
  on them and their files, My tasks, subtasks and checklists, a project's overview,
  archiving and the audit log.
- [Sign-in and accounts](authentication.md): sign-in methods, email links, sessions, deactivated
  accounts, the account pages and security emails.
- [Multi-factor authentication](mfa.md): second steps, who must have them, and when a session
  counts as confirmed.
- [Security measures](security-measures.md): the audit log, rate limits, the client IP, tokens,
  the name checks, the logo and icon anyone may fetch, webhooks' addresses, the lock order of
  concurrent changes, security headers and the Content Security Policy.
- [SLAs](slas.md): the response and resolution times the staff promise companies per request
  type, how they're counted, the business hours and the closed days, a company's SLA, a request's
  deadlines, missed deadlines, the staff's views and the reports.
- [A copy of a company's data](company-copy.md): the Data tab, who may take a copy, what's in the ZIP
  and what never is, who it's read as, how it's made in steps, downloaded and thrown away.
- [Logged time and reserved hours](hours.md): turning it on, rounding, whether time counts,
  logging time on a request, what it leaves in the history, bundles of reserved hours, the balance,
  who sees it, the hours report with its CSV files, and the emails about reserved hours.
- [Reports and graphs](reports.md): the staff's Reports page and its tabs, the graph above each
  report's table, and how graphs are drawn, coloured and added.
- [Webhooks](webhooks.md): who sets them up, what a webhook has, how news reaches it, retries and
  turning off, tests and sending again, what's sent (JSON and chat), why its changes are security changes, its address and
  secret, and verifying a delivery.
- [API](api.md): access tokens, turning the API on, how a call is checked, the endpoints, paging,
  errors, the OpenAPI description, and adding an endpoint.
- [Email](email.md): the templates, previewing them, Mailpit, and how emails leave the app.
- [Background jobs](jobs.md): the tick, the recurring and queued jobs, their history, the Jobs page,
  the commands and adding a job.
- [Design, accessibility and dark mode](design.md): the component library, tables, colours,
  keyboard support, dark mode, the brand assets and the brand colours a staff Admin chooses.
- [Languages](i18n.md): English (US), Dutch and Spanish, how the language is chosen, the
  translation catalogues, writing messages, time zones, formatting, the checks and adding a language.

## Running it

- [Self-hosting](https://docs.adiutor.dev/self-hosting/overview/), in the guide: running Adiutor on
  Docker, a plain Node.js server or Vercel, the first run, upgrades, background jobs, email, file
  storage, sign-in providers, the client IP address, secrets, logs and the commands.
  [Deploying and running Adiutor](deploying.md) points to its pages from the old headings.

## The project

- [Decision records](decisions/README.md): why Adiutor works the way it does, one significant
  decision per page, from invitation-only sign-up to the Docker image.
- [Contributing](../CONTRIBUTING.md), the [Code of Conduct](../CODE_OF_CONDUCT.md) and the
  [security policy](../SECURITY.md).
