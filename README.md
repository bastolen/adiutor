<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-on-dark.svg" />
    <img src="public/brand/logo.svg" alt="Adiutor" width="280" />
  </picture>
</h1>

[![CI](https://github.com/bastolen/adiutor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bastolen/adiutor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A shared service desk for IT service providers, agencies and consultancies.**

Adiutor gives the companies you support one place to raise requests and work them through with your
staff, without chasing emails. Each request is one conversation, from the first question to the
solution the company approves. Your staff see every company's requests; each company sees its own.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="sites/shared/screens/request-dark.png" />
  <img src="sites/shared/screens/request-light.png" width="880" alt="A request in Adiutor: the company's description with an invoice attached, then a conversation in which the staff reply that the problem is fixed and mark it done, and the company answers by email, with files, that part of it isn't. Beside it, the details: the reopened status, who it's assigned to, the subscribers, the type, the priority, the tag Billing and the fields Order number and Environment." />
</picture>

## Why Adiutor

- **One conversation per request.** Replies, decisions and status changes stay together, and your
  staff follow every request on a list or a board.
- **Companies manage their own users.** Each company's Admins invite their colleagues as Admin,
  Client or Watcher, so you don't have to.
- **Solutions the company approves.** Send a reply as the solution, and the company approves or
  denies it on the request or straight from the email.
- **Secure by default.** Passkeys, two-step verification that every Admin and Manager must use,
  and an audit log of every change to sign-ins and access.
- **Accessible, in light and dark.** Built to WCAG 2.2 AA, and everything works with the keyboard
  alone.
- **Everyone's own language and time.** English, Dutch and Spanish, with every time shown in the
  reader's own time zone, on the clock they prefer.

## Features

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="sites/shared/screens/board-dark.png" />
  <img src="sites/shared/screens/board-light.png" width="880" alt="The requests board in Adiutor, across companies: search, filters (tags too) and sort above lanes for Open, To do, In progress and Waiting, each card showing a request's number, type, title, company, priority, tags, who it's assigned to and a Move button." />
</picture>

- **Requests.** Companies raise requests, or the staff raise one for someone who asked by phone,
  and both sides work each one through in one conversation, with replies written in Markdown,
  mentions, internal notes and priorities only the staff see, and saved replies the staff put
  in with one choice. See [Requests](docs/requests.md).
- **Attachments.** Screenshots, logs, PDFs, Office files and screen recordings go with a request,
  a reply or a note: by a button, dropped on the form or pasted. Images, PDFs, screen
  recordings and many Office files show a small preview, a click opens a file in a viewer, a
  Files card lists every file on a request, and files are kept on the server's disk, in an
  S3-compatible bucket or on an SFTP server, chosen in Settings. See [Attachments](docs/requests.md#attachments) and
  [File storage](https://docs.adiutor.dev/self-hosting/file-storage/) in the guide.
- **Internal requests.** Your staff keep their own work next to the companies': an internal
  request has no company, and no company ever sees it. See
  [Internal requests](docs/requests.md#internal-requests).
- **Board and list.** All requests on a board with a lane per status, or as a list, with the same
  search and filters, across companies or on a company's page. See
  [The board](docs/requests.md#the-board).
- **Search.** Find a request by its number or by the words in its title, description and replies
  (from the start of a word, whatever its accents), with a line under each result saying where it
  was found. The staff's internal notes are searched for the staff only. See
  [Search](docs/requests.md#search).
- **Tags.** Your staff label requests with tags of their own, in a few colours, and find the
  requests that have every tag they pick, on the list and the board. Companies never see them. See
  [Tags](docs/requests.md#tags).
- **Custom fields.** Your staff ask for the facts their work needs on every request, such as an
  order number, a version or the environment: companies fill in theirs when they raise a request,
  and the staff keep fields of their own that companies never see. See
  [Custom fields](docs/requests.md#custom-fields).
- **Related and merged requests.** Your staff link requests that belong together, across
  companies and to internal requests, and see them side by side on each request; companies never
  see the links. A duplicate is merged into the request it repeats: it's cancelled with a pointer
  there, and its people follow the conversation in one place. See
  [Related and merged requests](docs/requests.md#related-and-merged-requests).
- **Ratings.** Once you turn them on, companies rate a done request from one to five stars, with a
  comment if they like, and everyone on the request sees it. See
  [Ratings](docs/requests.md#ratings).
- **Reports.** The staff see per month how many requests were raised, solved, cancelled and
  reopened, how many were still open at each month's end, and how long the first reply and the
  solution typically took, in total, per request type and per company, with graphs above the
  tables, and, with ratings on, how companies rated their done requests. See
  [Reports](docs/reports.md#the-requests-report).
- **SLAs.** Staff Admins set the response and resolution times promised per request type, counted
  on all days, on working days or in business hours, with closed days such as public holidays.
  Staff Admins and Managers give each company its SLA, and its requests then show their
  deadlines, paused while a request waits for the company. A missed one is noted in the
  conversation and can reach a webhook, and reports count the deadlines met and missed per month
  and type. See [SLAs](docs/slas.md).
- **Logged time and reserved hours.** The staff log the time they spend on each request, rounded as
  Settings says, and correct it with every version kept. The staff reserve hours for companies in
  bundles, and the time that counts comes off them, so the staff see on a company's Hours tab and on
  each request what it has left, and when it runs low. Its Admins, and the staff who choose to, get
  an email when the hours run low or are used up, a bundle is about to expire, or hours are added.
  The company sees what its hours went to on each request, and its Admins see the Hours tab too.
  Reports add up the hours reserved and the time logged per month and per company, in graphs of
  each month above the tables, and every company's balance, with the time and the bundles to
  download as CSV files, and logged time can reach a webhook. See [Logged time and reserved hours](docs/hours.md).
- **Emails and solutions.** The people on a request get an email when someone replies or changes
  its status, with links that open it in one click, and can answer by replying to the email, files
  included, once a mailbox for replies is set up. Someone at a company can also raise a request by
  writing to the support address, once they confirm it with a link sent to their account. The staff
  can send a reply as the solution, which the company approves or denies. See [Emails](docs/requests.md#emails) and
  [Solutions](docs/requests.md#solutions).
- **Projects and tasks.** Once a staff Admin turns them on, the staff plan work in projects beside
  the requests, each with a key its tasks are numbered with (`WEB-1`), and share a project with the
  companies it's for, which follow it or work along. Tasks have comments, files, assignees and
  subscribers, subtasks, checklists, links to each other, due dates with reminders by email,
  milestones, labels, estimates and logged time, on a list, a board and everyone's own My tasks, and
  an overview shows how a project stands. The staff link requests to tasks, or turn a request into
  one. See [Projects](docs/projects.md) and, in the guide,
  [Projects](https://docs.adiutor.dev/projects/projects/).
- **Webhooks.** Send what happens to requests to your own systems as signed JSON, or to a chat
  channel as a message, per request type and event, retried when a receiver is down. See
  [Webhooks](docs/webhooks.md).
- **An API.** Once the staff allow it, everyone can make access tokens for their own tools, which
  read requests, their history, companies, time and reserved hours as they would, and, made with
  Read and write, raise requests, reply, change statuses, add notes and log time as they may,
  marked "via the API". Apps the staff register connect through OAuth instead: each person allows
  an app on Adiutor, for as long as they choose, and can disconnect it on their Security page. A
  Postman collection in `postman/` tries every endpoint. See [API](docs/api.md).
- **Companies, users and roles.** Staff add companies and invite each company's first Admin, who
  invites the rest. Users can belong to several companies, with a role in each (Admin, Client or
  Watcher), and the staff have roles of their own. There's no public sign-up. See
  [Companies, users and roles](docs/companies-and-roles.md).
- **A copy of a company's data.** A company's Admins and the staff Admins take everything the company
  put into Adiutor out as a ZIP: requests with conversations and files, projects with their tasks,
  people and hours. Staff Admins can also take a copy with what only the staff see. See
  [A copy of a company's data](docs/company-copy.md).
- **Deleting for good.** Staff Admins delete a request or a task once they've typed its number,
  and an earlier version of a text, at once. An archived project or a deactivated company waits 14
  days, in which any staff Admin can cancel its deletion. See
  [Deleting a request](docs/requests.md#deleting-a-request) and
  [Deleting a company](docs/companies-and-roles.md#deleting-a-company).
- **Sign-in.** Email and password, passkeys, email links, and GitHub or Google accounts. See
  [Sign-in and accounts](docs/authentication.md).
- **Multi-factor authentication.** Authenticator apps, passkeys, email codes and backup codes,
  required for staff Admins and Managers and for company Admins. See
  [Multi-factor authentication](docs/mfa.md).
- **Security.** People see their recent activity and signed-in devices, and get an email when their
  access changes. A searchable audit log, rate limits and a strict Content Security Policy guard the
  rest. See [Security measures](docs/security-measures.md).
- **Sign in as a user.** Staff Admins, Managers and Support can see Adiutor the way a user does, to
  find out what isn't working for them. It lasts 30 minutes at most, and the user gets an email.
  See [Signing in as a user](docs/authentication.md#signing-in-as-a-user).
- **Setup in the browser.** A new installation is set up step by step: your account, two-step
  verification and the basics are required, everything else can be skipped, and the last step is a
  check of the server. See [First run](https://docs.adiutor.dev/self-hosting/first-run/) in the guide.
- **Background jobs.** Reminders, clean-ups and emails that can wait run in the background and are
  tried again when they fail. Staff Admins and Managers follow them under Logs → Jobs. See
  [Background jobs](docs/jobs.md).
- **Accessible, in light and dark mode.** Built to meet WCAG 2.2 AA in both modes, with full
  keyboard support. See [Design, accessibility and dark mode](docs/design.md).
- **Your brand.** Staff Admins upload a logo and choose an accent and a tint, and every page and
  email shows them in light and dark mode, adjusted where needed so text stays readable, or in one
  mode only; the browser tab icon is made from the logo. Every text names the staff instead of
  Adiutor, with a small "Powered by Adiutor". See [Brand](docs/design.md#brand).
- **Languages, time zones and clocks.** Staff Admins choose the languages Adiutor offers and its default;
  everyone can pick their own, and emails reach them in it. Times show in each person's own zone, on a
  12- or 24-hour clock: the default staff Admins choose, or their own.
  See [Languages](docs/i18n.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="sites/shared/screens/project-board-dark.png" />
  <img src="sites/shared/screens/project-board-light.png" width="880" alt="A project's board in Adiutor: filters above lanes for To do, In progress, In review and Closed, each card showing a task's number, title, priority, due date, labels, who it's assigned to and a Move button." />
</picture>

## Status

Adiutor is in early development. Requests are built, with assignees, subscribers, attachments,
tags, custom fields, related and merged requests, ratings, saved replies, emails, replies and new
requests by email, and solutions the company approves. So are projects with their tasks, SLAs with
their deadlines, logged time and reserved hours, reports with graphs, webhooks, companies, roles,
invitations and sign-in security.

## Tech stack

- **App:** [Next.js](https://nextjs.org) 16 (App Router, Cache Components), React 19 and
  TypeScript, with [next-intl](https://next-intl.dev) for languages
- **Interface:** Tailwind CSS 4, [Radix UI](https://www.radix-ui.com),
  [Lucide](https://lucide.dev) icons and, for the graphs on Reports, [Recharts](https://recharts.org)
- **Sign-in:** [Better Auth](https://www.better-auth.com), with passkeys, two-factor
  authentication, email links and GitHub and Google sign-in
- **Data:** PostgreSQL 18 with [Drizzle ORM](https://orm.drizzle.team), and Zod for validation
- **Files:** a folder on disk, any S3-compatible bucket (signed with
  [aws4fetch](https://github.com/mhart/aws4fetch)) or SFTP (with [ssh2](https://github.com/mscdex/ssh2)),
  with previews drawn by [sharp](https://sharp.pixelplumbing.com) and, for PDFs,
  [PDFium](https://pdfium.googlesource.com/pdfium/) in WebAssembly
- **Email:** [React Email](https://react.email) templates sent over SMTP, through a mail server
  set up in Settings or the environment, with [Mailpit](https://mailpit.axllent.org) catching them in
  development, and replies read over IMAP with [ImapFlow](https://imapflow.com) and
  [mailparser](https://nodemailer.com/extras/mailparser/)
- **Tests:** Vitest with Testing Library, and Playwright with axe
- **Tooling:** pnpm, Docker Compose, ESLint (Airbnb style), Prettier, Stylelint, Husky and
  commitlint
- **Automation:** GitHub Actions, Release Please, Renovate and Dependabot
- **Website and guide:** [Astro](https://astro.build) and, for the guide,
  [Starlight](https://starlight.astro.build), styled with Tailwind on the app's own theme

## Quick start

You need Node.js 26.13 or newer, the current LTS (see `.nvmrc`), pnpm (install it once with
`npm install --global pnpm`; it switches to the version the project pins by itself) and Docker (for
the local database and mail viewer).

```bash
pnpm install
cp .env.example .env    # then set BETTER_AUTH_SECRET and CRON_SECRET (openssl rand -base64 32 each)
pnpm services:up        # start PostgreSQL, Mailpit and test storage servers in Docker
pnpm db:migrate         # create the tables
pnpm dev
```

Open <http://localhost:3000>. On the first run it goes to `/setup`, where you create your Admin
account, protect it with two-step verification and choose the name users see, the languages and the
times. The five steps after that can be skipped, and the last step checks the server. After that,
sign in at `/auth`. Every email the app sends shows up in Mailpit at <http://localhost:8025>.

To try every role, `pnpm db:seed --yes` replaces the local data with test companies and accounts
(`scripts/seed-dev.ts` lists them) and sample requests, some with files attached; add
`--admin-mail you@adiutor.dev` to also get a staff Admin you can sign in to with your own GitHub or
Google account. [Local development](docs/development.md) has more on the first run, the test
accounts, starting over and every script.

### Running the tests

```bash
pnpm test                               # unit and component tests
pnpm test:integration                   # service tests against the test database
pnpm exec playwright install chromium   # once, for the end-to-end tests
pnpm test:e2e                           # end-to-end tests
pnpm lint && pnpm format:check && pnpm typecheck
pnpm ci:local                           # everything CI checks, in one go
```

The integration and end-to-end tests need `pnpm services:up` running. See [Testing](docs/testing.md).

## Documentation

The [docs](docs/README.md) go into detail, one topic each:

| Page                                                      | What it covers                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Local development](docs/development.md)                  | First run, test accounts, starting over, every script                                              |
| [Where the code lives](docs/project-structure.md)         | The folders of the repository                                                                      |
| [Testing](docs/testing.md)                                | Unit, integration and end-to-end tests                                                             |
| [Code style and tooling](docs/code-style.md)              | Linters, formatting, JSDoc, editor setup, Git hooks                                                |
| [CI, releases and dependencies](docs/ci-and-releases.md)  | CI, protecting `main` and `production`, security advisories, releases, dependency updates          |
| [Companies, users and roles](docs/companies-and-roles.md) | Roles and permissions, staff screens, invitations                                                  |
| [Requests](docs/requests.md)                              | Statuses, types and priorities, numbers, text, who may do what, the pages                          |
| [Projects](docs/projects.md)                              | Keys, who may do what, staff, companies, levels, the lead, tasks, milestones, labels, the overview |
| [Sign-in and accounts](docs/authentication.md)            | Sign-in methods, sessions, account pages, security emails                                          |
| [Multi-factor authentication](docs/mfa.md)                | Second steps, who needs them, confirming sessions                                                  |
| [Security measures](docs/security-measures.md)            | Audit log, rate limits, tokens, names, lock order, headers, CSP                                    |
| [SLAs](docs/slas.md)                                      | Times per request type, business hours, closed days, deadlines, reports                            |
| [A copy of a company's data](docs/company-copy.md)        | The Data tab, what's in the ZIP, who it's read as, making, downloading, deleting                   |
| [Logged time and reserved hours](docs/hours.md)           | Turning it on, rounding, what counts, logging, bundles, the balance, the report, emails            |
| [Reports and graphs](docs/reports.md)                     | The Reports page, the graphs above its tables, drawing and adding a graph                          |
| [Webhooks](docs/webhooks.md)                              | Who sets them up, addresses, secrets, verifying a delivery                                         |
| [API](docs/api.md)                                        | Access tokens, apps (OAuth), the endpoints, paging, errors, OpenAPI, Postman                       |
| [Email](docs/email.md)                                    | Templates, previews, Mailpit, how emails are sent                                                  |
| [Background jobs](docs/jobs.md)                           | The tick, recurring and queued jobs, the Jobs page, commands, adding a job                         |
| [Design, accessibility and dark mode](docs/design.md)     | Components, tables, colours, keyboard support, dark mode, brand                                    |
| [Languages](docs/i18n.md)                                 | Choosing a language, translation catalogues, time zones, the time format, formatting, checks       |
| [Self-hosting][guide-self-hosting] (the guide)            | Docker, a Node.js server or Vercel, first run, upgrades, jobs, mail, files, secrets, logs          |
| [Decision records](docs/decisions/README.md)              | Why Adiutor works the way it does, one decision per page                                           |
| [The website and the guide](sites/README.md)              | adiutor.dev and the guide: building, previewing, checking and publishing them                      |

[guide-self-hosting]: https://docs.adiutor.dev/self-hosting/overview/

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project,
the code style and how to get a change merged. Please follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please don't report security issues in public issues or pull requests. Report them privately
through the repository's **Security** tab (**Report a vulnerability**), or, without a GitHub
account, by email to **adiutor@bastolen.nl**. [SECURITY.md](SECURITY.md) has the details.

## License

The code is released under the [MIT License](LICENSE).

The MIT License covers the source code only. The Adiutor name, logo and other brand assets
(including the files listed in [NOTICE](NOTICE)) are not covered by it and may not be used to
represent other projects or products without permission.

The fonts Adiutor ships, [Inter](https://github.com/rsms/inter) and
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), are under the SIL Open Font License
1.1 (see `LICENSES/`).
