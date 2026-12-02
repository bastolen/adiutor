# The sites: adiutor.dev and the guide

Adiutor's two public websites live here, apart from the app:

| Folder    | Site                                         | What it is                                                                                                                                                     |
| --------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main/`   | [adiutor.dev](https://adiutor.dev)           | The landing page and its 404 page ([main/README.md](main/README.md))                                                                                           |
| `docs/`   | [docs.adiutor.dev](https://docs.adiutor.dev) | The guide for company users, staff, staff Admins and operators ([docs/README.md](docs/README.md))                                                              |
| `shared/` | —                                            | What both use: the fonts, the logos, the sites' extra colour tokens, the `Screenshot` component, the pictures the README and the website show, and the version |

Both are static [Astro](https://astro.build) sites styled with [Tailwind](https://tailwindcss.com)
on the app's own theme (`../src/styles/theme.css`): the same colours, fonts and dark mode as the
app, from one source. The guide is built with [Starlight](https://starlight.astro.build), Astro's
documentation framework, and is written in Markdown and MDX. Why: decision 0060
(`../docs/decisions/`).

Neither site sets cookies, runs analytics or loads anything from another site: fonts, images and
the guide's search index are served from the site itself.

## A workspace of its own

`sites/` is a pnpm workspace of its own (`pnpm-workspace.yaml`, packages `main`, `docs` and
`shared`), with its own lockfile, linters and checks. The app's tooling skips it (ESLint,
Stylelint, Prettier, Tailwind, TypeScript, the Docker build, Vercel and Release Please), and its
dependencies never reach the app's install or image. Renovate updates them as one group.

Run its commands from here, or from the repository root with `pnpm --dir sites <command>`:

| Command                              | What it does                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------ |
| `pnpm install`                       | Installs the sites' dependencies (needs the Node and pnpm versions the app uses)     |
| `pnpm dev:main`, `pnpm dev:docs`     | Astro's dev server for one site, reloading as you edit                               |
| `pnpm build`                         | Builds both sites into `main/dist` and `docs/dist`, then checks each against its CSP |
| `pnpm build:main`, `pnpm build:docs` | Builds and checks one site                                                           |
| `pnpm serve main`, `pnpm serve docs` | Serves a build the way nginx will (below)                                            |
| `pnpm check`                         | Checks every page of both builds with axe and for CSP violations (below)             |
| `pnpm lint`, `pnpm lint:fix`         | ESLint (scripts, configs and `.astro` files) and Stylelint                           |
| `pnpm format`, `pnpm format:check`   | Prettier, with the Astro and Tailwind plugins                                        |
| `pnpm typecheck`                     | `tsc` for the scripts and checks, `astro check` for each site                        |

The code style follows the app's (`../docs/code-style.md`): Airbnb with braces everywhere, a
`/** @file */` comment on every file and JSDoc on every export, no `any` and no `!`. The
pre-commit hook runs the closest `lint-staged.config.mjs`, so staged files here go through this
workspace's linters.

## Previewing with the real headers

The dev server sends no security headers. To see a site as it will be served, build it and serve
the build:

```bash
pnpm build && pnpm serve docs
```

`scripts/serve.mjs` serves `main/dist` (port 4410) or `docs/dist` (port 4420) with the headers from
that site's `nginx/security-headers.conf`, the Content Security Policy included, and resolves
addresses as nginx does (clean URLs, the 404 page). It leaves out the two headers that only make
sense over HTTPS: HSTS and `upgrade-insecure-requests`. `--port <n>` picks another port.

## The Content Security Policy

Each site's policy is in its `nginx/security-headers.conf`, and allows only the site's own files.
The website runs no scripts at all (`default-src 'none'`); the guide runs Starlight's scripts from
its own files, plus the few small inline scripts Starlight writes into every page, each allowed by
its hash.

`pnpm build` runs `scripts/check-csp.mjs` after each build. It fails when an inline script has no
hash in the policy, when the policy keeps a hash no page uses any more, when a page has a
`<style>` element or a `style` attribute the policy refuses, and when an element has an `on…`
handler. A script the policy doesn't allow yet is shown with its code and the pages it's on: read
it first, since allowing it lets it run on the live site (a dependency update can bring one). Then
the check prints the `script-src` that matches the build: copy it into the site's
`security-headers.conf`, and install that file on the server with the upload.

Adding JavaScript to the website later: an Astro `<script>` or an island is bundled into
`/_astro/*.js`, which needs `script-src 'self'` in `main/nginx/security-headers.conf`, and an
island also brings Astro's small inline loader, whose hash the check reports.

## Checks

`pnpm check` runs `checks/sites.spec.ts` with Playwright against both builds, served by
`serve.mjs` with their real headers. Every page in each build's sitemap, and each 404 page, is
loaded in light and dark mode, and fails on any CSP violation, any console error and any of axe's
WCAG 2.2 A and AA findings (the rules the app's own pages pass), except those left out on purpose,
each with its reason (`ACCEPTED_FINDINGS` in `checks/sites.spec.ts`). Build first: the checks read
the builds, they don't make them.

CI runs the install, the audit, lint, format, typecheck, both builds and these checks on every
pull request (`../docs/ci-and-releases.md`).

The app's own static checks run one more, from the repository root: `pnpm sites:check-reference`
fails when the guide's Environment variables, Webhook events or Emails page misses a variable,
event or email the code has, or names one it no longer has (`docs/README.md`).

## Publishing

Both sites describe a release, so they're built from the latest release's tag and uploaded by
hand after each release, to the nginx server that hosts them. Nothing about the server is kept in
GitHub. The first upload waits for the first release that has `sites/` in it.

### Setting up a site on the server

Once per site, before its first upload. nginx refuses a site whose certificate doesn't exist yet,
and Let's Encrypt can't issue that certificate until nginx answers for the domain, so a site starts
with only its plain-HTTP server. The steps below are for the guide; for the website, use
`adiutor.dev` and the files in `main/nginx/`, and ask for `-d adiutor.dev -d www.adiutor.dev`.

1. Point the domain at the server: a DNS record in Cloudflare, proxied like the other domain.
2. Make the folders, and install the site and its headers from `docs/nginx/`:

   ```bash
   sudo mkdir -p /var/www/docs.adiutor.dev /var/www/letsencrypt /etc/nginx/snippets
   sudo cp docs.adiutor.dev.conf /etc/nginx/sites-available/docs.adiutor.dev
   sudo cp security-headers.conf /etc/nginx/snippets/docs.adiutor.dev-security-headers.conf
   ```

3. Turn on only the plain-HTTP server, which answers Let's Encrypt's challenge. The `sed` copies
   the block from its `# Plain HTTP` comment to the `}` that closes it:

   ```bash
   sudo sh -c "sed -n '/^# Plain HTTP/,/^}/p' /etc/nginx/sites-available/docs.adiutor.dev > /etc/nginx/sites-enabled/docs.adiutor.dev"
   sudo nginx -t && sudo systemctl reload nginx
   ```

4. Get the certificate. The deploy hook reloads nginx after each renewal; without it, nginx keeps
   serving the old certificate until it expires:

   ```bash
   sudo certbot certonly --webroot -w /var/www/letsencrypt -d docs.adiutor.dev --deploy-hook "systemctl reload nginx"
   ```

   If Cloudflare sends the challenge on to HTTPS (Always Use HTTPS), it fails, since the site has
   no certificate yet: turn the record's proxy off until the certificate is issued, then on again.

5. Turn on the whole site, in place of the plain-HTTP part:

   ```bash
   sudo ln -sf /etc/nginx/sites-available/docs.adiutor.dev /etc/nginx/sites-enabled/docs.adiutor.dev
   sudo nginx -t && sudo systemctl reload nginx
   ```

Then upload its build as below.

### After each release

1. Build from the tag:

   ```bash
   git checkout v<version>
   pnpm --dir sites install --frozen-lockfile
   pnpm --dir sites build
   ```

2. Upload each build (the trailing slash copies the folder's contents, dotfiles too):

   ```bash
   rsync -av --delete sites/main/dist/ you@server:/var/www/adiutor.dev/
   ```

   ```bash
   rsync -av --delete sites/docs/dist/ you@server:/var/www/docs.adiutor.dev/
   ```

3. When a `nginx/` file changed (a new CSP hash, say), install it as the comment at the top of the
   site's `.conf` shows, then `sudo nginx -t && sudo systemctl reload nginx`.
4. Purge Cloudflare's cache for both domains. The files under `/_astro/` have their content's hash
   in their name and are cached for a year, so the HTML pages are what needs purging.
5. Check the headers with `curl -sI https://adiutor.dev/` and `curl -sI https://docs.adiutor.dev/`.

A fix to the website alone may go out from `main` before the next release, as long as nothing in
`shared/` or the website's text speaks of what isn't released yet.
