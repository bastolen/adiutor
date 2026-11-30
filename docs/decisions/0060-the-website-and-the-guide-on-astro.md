# 0060. The website and the guide: a workspace of their own, on Astro

- **Status:** Accepted
- **Date:** 2026-11-27

## Context

The developer documentation in `docs/` is written for people who work on Adiutor. The people who
use it and run it (company users, staff, staff Admins and operators) had no guide of their own,
and the adiutor.dev landing page was hand-written HTML and CSS kept outside the repository. Both
sites should look like the app, change with it, stay static (no cookies, no analytics, nothing from
another site, a strict Content Security Policy) and leave room for interactive examples later.

## Decision

- **`sites/` is a pnpm workspace of its own** (`main`, `docs`, `shared`), with its own lockfile,
  linters and checks. The app's tools, the Docker build, Vercel and Release Please skip it, so the
  sites' dependencies never reach the app's install or image. CI builds and checks it in its own
  job ([sites/README.md](../../sites/README.md)).
- **Both sites are [Astro](https://astro.build), styled with Tailwind on the app's `theme.css`**,
  imported as it is: one source for colours, fonts and dark mode.
- **The guide is [Starlight](https://starlight.astro.build)**: Markdown and MDX pages, a sidebar,
  static search (Pagefind) and a check that fails the build on a broken link.
- **The sites describe a release:** they're built from its tag and uploaded by hand to the nginx
  server that hosts adiutor.dev, with nothing about the server in GitHub. Each site's CSP lives in
  its `nginx/security-headers.conf`, and every build is checked against it (`check-csp.mjs`) and
  with axe in light and dark (`pnpm check`).
- **English first.** The guide takes over the operator documentation in `docs/deploying.md` once
  its Self-hosting section is written, and from then on a change people can see, or operators
  need, updates its guide page in the same change.
- **Pictures come from the docs flavour of the dev seed** (`pnpm db:seed --docs`: "Adiutor",
  `@adiutor.dev`), taken by `pnpm sites:screenshots`.

## Consequences

- Two workspaces to keep current; Renovate updates the sites' dependencies as one group, and
  Starlight is still 0.x, so an update may need small changes.
- The guide's CSP allows Pagefind's WebAssembly (`'wasm-unsafe-eval'`) and lists the hashes of
  Starlight's inline scripts, which a Starlight update may change; the build says which.
- A fix to the guide waits for the next release, or is built from the release's tag with the fix.

## Alternatives considered

- **Docusaurus** for the guide: mature, but every page runs a React app with its own styling, so
  the app's tokens would need translating, and the website would be on a second framework.
- **Plain HTML and CSS** for the website, as before: no build, but every change to the app's look
  repeated by hand, and no components to share with the guide.
- **Pages inside the Next.js app:** one deployment, but the guide would ride on the app's release
  and runtime, and operators need it before they have an app running.
