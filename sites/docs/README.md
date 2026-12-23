# The Adiutor guide

The guide at [docs.adiutor.dev](https://docs.adiutor.dev) explains Adiutor to the people who use
it and run it, in much more detail than the app shows: company users, staff, staff Admins and
operators. It's built with [Starlight](https://starlight.astro.build), Astro's documentation
framework, and styled with Tailwind on the app's theme. The developer documentation stays in the
repository's `docs/`. How the sites are built, previewed, checked and published:
[../README.md](../README.md).

## What's here

| Path                          | What it is                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/content/docs/`           | The pages: `index.mdx` (Welcome), `concepts.mdx`, and a folder per section                                                                              |
| `src/components/`             | Starlight components replaced with the guide's own: `HeaderLinks` (the version, the website, GitHub) and `Footer` (the licence and the fonts' licences) |
| `src/styles/global.css`       | Tailwind, the app's `theme.css` and `../shared/styles/site.css`, with Starlight's colours set from the app's tokens                                     |
| `src/content.config.ts`       | The pages' collection and front matter (Starlight's)                                                                                                    |
| `astro.config.mjs`            | Starlight's settings: the title and logo, the sidebar, the header and footer, the links check                                                           |
| `public/`                     | Files served as they are: the favicon and the fonts' licences                                                                                           |
| `nginx/docs.adiutor.dev.conf` | The nginx site: HTTPS, clean URLs, caching, the 404 page                                                                                                |
| `nginx/security-headers.conf` | The Content Security Policy, HSTS and the other headers, included per location                                                                          |

## The sections

Each folder under `src/content/docs/` is one section of the sidebar, in this order:

| Folder          | Section          | For                                                                                                        |
| --------------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `using/`        | Using Adiutor    | Everyone with an account, above all the people at a company                                                |
| `staff/`        | Working requests | The staff: requests, companies, users, invitations, logs                                                   |
| `projects/`     | Projects         | Everyone in a project: its overview, setting it up, tasks, the board, milestones, labels and time          |
| `settings/`     | Settings         | Staff Admins: every tab of Settings                                                                        |
| `self-hosting/` | Self-hosting     | Operators: installing, configuring and upgrading Adiutor                                                   |
| `reference/`    | Reference        | Everyone: environment variables, roles, statuses, webhook events, emails, Markdown, keyboard use, security |

A page appears in its section's sidebar on its own, ordered by `sidebar.order` in its front matter;
a new section is a new folder plus a line in `sections` in `astro.config.mjs`.

## Writing a page

A page is a Markdown file (`.md`), or MDX (`.mdx`) when it uses a component. Its front matter gives
its title, the description search engines and link previews show, and its place in the sidebar:

```md
---
title: Raising a request
description: Asking the staff for something, from the title to the files, and what happens next.
sidebar:
  order: 5
---
```

Every page follows the same shape, so readers know where to look:

1. **Who and what:** one or two sentences on who the page is for and what it covers.
2. **Steps**, with every label exactly as the app shows it in English (`src/messages/en-US/` in the
   repository), in bold.
3. **A worked example** with the people and companies of the docs seed (`Adiutor Alpha`,
   `@adiutor.dev`), never real people or other companies.
4. **Screenshots** in light and dark (below).
5. **"Who can do this", "Good to know"** and the related pages.

The app's wording applies: the staff and companies, "requests", the roles Admin, Client and
Watcher. Docker examples use Docker Hub's `bastolen/adiutor`, pinned to the release the guide
describes. A fenced code block can't hold a variable, so a command or file that names the image is
Starlight's `Code` component with `DOCKER_IMAGE` from `../shared/version.ts`:

```mdx
import { Code } from '@astrojs/starlight/components';
import { DOCKER_IMAGE } from '@adiutor-sites/shared/version';

<Code lang="bash" code={`docker pull ${DOCKER_IMAGE}`} />
```

**Components** in an MDX page come from Starlight (`Steps`, `Tabs` and `TabItem`, `Aside`,
`Card`, `CardGrid`, `LinkCard`) or from `../shared/components/`. Starlight's asides also work in
plain Markdown: `:::note`, `:::tip`, `:::caution` and `:::danger`. An interactive component is an
Astro island; it brings scripts the Content Security Policy has to allow (`../README.md`).

**Links** between pages are written from the site's root (`/using/files/`), and every one is
checked when the guide builds (`starlight-links-validator`): a link to a page or heading that
doesn't exist fails the build.

**Three reference pages are checked against the code** by `pnpm sites:check-reference` (from the
repository root; CI's static checks run it, `../../scripts/check-reference.ts`), so keep their
format: on **Environment variables**, every variable is a row of a table headed `Variable`, its
first cell the name as code (`` `SMTP_URL` ``); on **Webhook events**, every event is a row of the
table headed `Event`, its first cell the event's key as code; on **Emails**, every email's row
starts with its key as an HTML comment, `<!-- email: magic-link -->` (the template's file name, and
`security-notice/<kind>` for each kind of security notice and `hours-notice/<kind>` for each kind of
email about reserved hours), which is why that page stays Markdown.

**Screenshots** go in `src/assets/screens/`, a light and a dark file per screen, taken with
`pnpm sites:screenshots` from the repository root by the section's spec in `e2e/screenshots/`
(`using.spec.ts` for "Using Adiutor", in `src/assets/screens/using/`), at twice the screen's
pixels, and are shown with `GuideScreenshot` (`src/components/`):

```mdx
import GuideScreenshot from '../../../components/GuideScreenshot.astro';
import requestDark from '../../../assets/screens/using/request-details-dark.png';
import requestLight from '../../../assets/screens/using/request-details-light.png';

<GuideScreenshot light={requestLight} dark={requestDark} alt="A request's Details card." />
```

`GuideScreenshot` shows each picture at the size the app shows it (the shared `Screenshot` with
`density={2}`), as WebP in several widths, framed by a thin border, and in the reader's mode.

## The theme and the header

`src/styles/global.css` sets Starlight's colour variables from the app's tokens, so the guide uses
the app's colours in both modes, and every text colour meets WCAG AA. Starlight's theme picker
(Auto, Light, Dark) sets the page's colour scheme, which the app's `light-dark()` colours follow.

The header shows the release the guide describes (`v1.0`, from the root `package.json` through
`../shared/version.ts`), a link to the website and one to GitHub.

## Search

Starlight's search is [Pagefind](https://pagefind.app): the build writes a static index to
`dist/pagefind/`, which the browser searches itself, with nothing sent anywhere. It runs as
WebAssembly, which is why the guide's Content Security Policy allows `'wasm-unsafe-eval'`, and it
needs nginx to serve `.wasm` files as `application/wasm`.

The search button shows Starlight's "⌘K" or "Ctrl K" hint next to "Search", while its name is
"Search": the hint is its keyboard shortcut, which it gives assistive technology through
`aria-keyshortcuts`. axe reports that as a name that doesn't hold what the button shows, so the
sites' checks leave that one finding out, with the reason (`ACCEPTED_FINDINGS` in
`../checks/sites.spec.ts`).

## Later

Dutch and Spanish come through Starlight's own translations, a folder per language next to the
English pages. A blog, versioned guides and other search engines aren't planned yet.
