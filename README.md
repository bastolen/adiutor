<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-on-dark.svg" />
    <img src="public/brand/logo.svg" alt="Adiutor" width="280" />
  </picture>
</h1>

[![CI](https://github.com/bastolen/adiutor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bastolen/adiutor/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/bastolen/adiutor?label=release)](https://github.com/bastolen/adiutor/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A shared service desk for the companies you support.**

[Website](https://adiutor.dev) · [Guide](https://docs.adiutor.dev) ·
[Releases](https://github.com/bastolen/adiutor/releases)

Adiutor gives the companies you support one place to raise requests and work them through with your
staff, without chasing emails. Each request is one conversation, from the first question to the
solution the company approves. It's made for IT service providers, agencies and consultancies, free
and open source, and runs on your own server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="sites/shared/screens/request-dark.png" />
  <img src="sites/shared/screens/request-light.png" width="880" alt="A request in Adiutor: the company's description with an invoice attached, then a conversation in which the staff reply that the problem is fixed and mark it done, and the company answers by email, with files, that part of it isn't. Beside it, the details: the reopened status, who it's assigned to, the subscribers, the type, the priority, the tag Billing and the fields Order number and Environment." />
</picture>

## Features

- **Requests.** One conversation per request, with files, mentions and internal notes, on a list or
  a board.
- **Solutions the company approves.** Send a reply as the solution, and the company approves or
  denies it, also straight from the email.
- **Projects and tasks.** Plan bigger work with milestones, due dates and a board, together with the
  companies it's for.
- **SLAs and reports.** Promise response and resolution times, see every deadline, and follow the
  numbers per month in graphs.
- **Logged time and reserved hours.** Log time on requests, and see what's left of the hours
  reserved for a company.
- **Email, webhooks and an API.** Answer a request by replying to its email, once a mailbox is set
  up, and connect your own tools.
- **Secure by default.** Passkeys, two-step verification that every Admin and Manager must use, and
  an audit log.
- **Made to be yours.** Your logo and colours, in English, Dutch and Spanish, in light and dark mode,
  and everything works with the keyboard alone.

Projects, logged time and the API are off until you turn them on.
The [guide](https://docs.adiutor.dev) explains every feature.

## Run it

You need Docker with Compose. In an empty folder of its own:

```bash
curl -fsSL https://raw.githubusercontent.com/bastolen/adiutor/production/install.sh | sh
docker compose run --rm app pnpm db:migrate
docker compose up -d
```

The [script](install.sh) asks for your address and which PostgreSQL to use, and writes `compose.yaml`
and `.env`. Then open Adiutor in your browser, which sets it up with you step by step.

- [Quick start](https://docs.adiutor.dev/self-hosting/quick-start/): try it on your own computer.
- [Self-hosting](https://docs.adiutor.dev/self-hosting/overview/): what a real server needs, with
  Docker, Node.js or Vercel.
- [Upgrading](https://docs.adiutor.dev/self-hosting/upgrading/): backups and moving to a new release.

## Develop it

You need Node.js 26.13 or newer, pnpm and Docker.

```bash
pnpm install
cp .env.example .env    # then set BETTER_AUTH_SECRET and CRON_SECRET (openssl rand -base64 32 each)
pnpm services:up        # PostgreSQL, Mailpit and test storage servers in Docker
pnpm db:migrate
pnpm dev
```

Open <http://localhost:3000>; every email the app sends shows up in Mailpit at
<http://localhost:8025>. [Local development](docs/development.md) has the test accounts and every
script, and [Testing](docs/testing.md) how to run the tests.

Adiutor is built with [Next.js](https://nextjs.org), React and TypeScript, Tailwind CSS and
[Radix UI](https://www.radix-ui.com), PostgreSQL with [Drizzle ORM](https://orm.drizzle.team), and
[Better Auth](https://www.better-auth.com).

## Documentation

- [The guide](https://docs.adiutor.dev), for everyone who uses, sets up or hosts Adiutor.
- [Developer documentation](docs/README.md), one topic per page.
- [Decision records](docs/decisions/README.md), on why Adiutor works the way it does.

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
