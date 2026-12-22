# adiutor.dev

The website at [adiutor.dev](https://adiutor.dev): one landing page, a 404 page and the files around
them, built with Astro and Tailwind on the app's theme. Its one small script runs the carousel, and it sets no cookies;
its fonts and images are its own. How the sites are built, previewed, checked and published:
[../README.md](../README.md).

## What's here

| Path                          | What it is                                                                                                                                                                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/index.astro`       | The landing page: the hero, why Adiutor, the screenshots (from `../shared/screens/`), projects and tasks, the features, running it                                                                                                                 |
| `src/pages/404.astro`         | The page for addresses that don't exist                                                                                                                                                                                                            |
| `src/layouts/Base.astro`      | Every page's frame: the head (title, description, Open Graph, icons), the skip link, the header and the footer                                                                                                                                     |
| `src/components/`             | The page's parts: `Hero`, `DemoRequest` (the example request and its animation), `WhyPoints`, `Points` (a list of short points), `Carousel` (the pictures, one at a time), `FeatureList`, `RunIt`, `Section`, `Button`, `SiteHeader`, `SiteFooter` |
| `src/styles/global.css`       | Tailwind, the app's `theme.css` and `../shared/styles/site.css`, plus the page's container and base styles                                                                                                                                         |
| `public/`                     | Files served as they are: the favicon, `robots.txt`, `images/og.png`, the fonts' licences and `.well-known/security.txt`                                                                                                                           |
| `nginx/adiutor.dev.conf`      | The nginx site: HTTPS, redirects to the bare domain, caching, the 404 page                                                                                                                                                                         |
| `nginx/security-headers.conf` | The Content Security Policy, HSTS and the other headers, included per location                                                                                                                                                                     |

`pnpm build` (from `sites/`) writes the site to `dist/`, with the sitemap made from the pages.
Styles, fonts and images land in `dist/_astro/` with their content's hash in their names, which
nginx lets browsers keep for a year.

## Styling

Colours, fonts and dark mode come from the app's `src/styles/theme.css`, so the website changes
with the app. Write Tailwind classes with the app's semantic tokens (`bg-surface`,
`text-muted-foreground`, `text-primary`, ...), never fixed colours, as in the app; dark mode
follows the visitor's system setting through the tokens, with no script. The few colours the sites
need beyond the app's (the "In progress" chip, the card shadow) are in
`../shared/styles/site.css`. A part whose styling a utility class would make unreadable, like the
example request's timeline, keeps it in its component's `<style>`, which Astro scopes to that
component.

## Keeping it current

- **When the app's screens change:** take the screenshots again with `pnpm sites:screenshots` from
  the repository root (`../../docs/development.md`), which writes them to `../shared/screens/`,
  where the README shows the request too. `Screenshot` reads each file's size, so
  nothing else needs changing.
- **When the features change:** update `FeatureList.astro`, six points on the main ones, and
  the repository's README, which is as short. The guide has every feature.
- **Running it:** `RunIt.astro` shows Docker Hub's `bastolen/adiutor` image, the shorter of the two
  addresses the image is published under; the sites never show the `ghcr.io` one.
- **Every November:** move `Expires` in `public/.well-known/security.txt` a year on (it's
  2027-11-26 now; RFC 9116 asks for less than a year ahead).
- **The social preview** (`public/images/og.png`, 1200×630) is a picture of the hero's headline
  and example request. Make it again if either changes.
- **The fonts** (`../shared/fonts/`) are the app's Inter and JetBrains Mono, Latin only; text in
  other scripts falls back to the system font.
- **Email addresses** in a page go between `<!--email_off-->` and `<!--/email_off-->`, like the
  footer's in `SiteFooter.astro`. Otherwise
  Cloudflare's Email Address Obfuscation rewrites them into links that need a script, which the
  Content Security Policy blocks. Better still, turn the setting off for adiutor.dev.

## Brand and licences

The Adiutor name and logo aren't covered by the code's MIT License (see `NOTICE` in the
repository). Inter and JetBrains Mono are under the SIL Open Font License 1.1; their licence texts
are served from `/fonts/` and linked from the footer.
