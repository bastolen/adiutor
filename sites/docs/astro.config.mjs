/**
 * @file Astro configuration for the guide at docs.adiutor.dev (sites/docs/README.md): Starlight,
 * Astro's documentation framework, with Tailwind and the app's theme.
 *
 * A static site, like the website: every page is HTML at build time. Styles and images are files
 * of their own, never inlined, because the Content Security Policy allows only the guide's own
 * files (`nginx/security-headers.conf`). Broken links between pages fail the build.
 * @see https://starlight.astro.build/reference/configuration/
 */
import starlight from '@astrojs/starlight';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';

/** The repository, for the "Edit page" links and the header's GitHub link. */
const repository = 'https://github.com/bastolen/adiutor';

/**
 * The guide's sections, in the sidebar's order. Each lists its folder's pages, ordered by their
 * front matter's `sidebar.order`, so a new page appears without touching this file.
 */
const sections = [
  { label: 'Using Adiutor', directory: 'using' },
  { label: 'Working requests', directory: 'staff' },
  { label: 'Projects', directory: 'projects' },
  { label: 'Settings', directory: 'settings' },
  { label: 'Self-hosting', directory: 'self-hosting' },
  { label: 'Reference', directory: 'reference' },
];

export default defineConfig({
  /** The address the sitemap and the canonical links build on. */
  site: 'https://docs.adiutor.dev',
  /** Keeps the HTML as written, as the website does (`../main/astro.config.mjs`). */
  compressHTML: false,
  /** Stylesheets as files: the CSP's `style-src 'self'` refuses inline styles. */
  build: { inlineStylesheets: 'never' },
  /**
   * Pages that moved, so links to their old addresses keep working. The static build writes each
   * old address as a small page that sends the browser on at once (a refresh and a canonical link,
   * no script or style), which nginx serves like any other page.
   */
  redirects: {
    '/staff/prepaid-hours': '/staff/reserved-hours/',
    '/using/prepaid-hours': '/using/reserved-hours/',
  },
  integrations: [
    starlight({
      title: 'Adiutor',
      description:
        'The guide to Adiutor, the shared service desk: using it, working requests, its settings and running it yourself.',
      logo: {
        light: '../shared/brand/logo.svg',
        dark: '../shared/brand/logo-on-dark.svg',
        alt: 'Adiutor',
        replacesTitle: true,
      },
      favicon: '/favicon.ico',
      social: [{ icon: 'github', label: 'GitHub', href: repository }],
      editLink: { baseUrl: `${repository}/edit/main/sites/docs/` },
      customCss: ['./src/styles/global.css'],
      /** The header's links (the version and the website) and the footer's notices. */
      components: {
        SocialIcons: './src/components/HeaderLinks.astro',
        Footer: './src/components/Footer.astro',
      },
      sidebar: [
        { label: 'Welcome', link: '/' },
        { label: 'Concepts', link: '/concepts/' },
        ...sections.map(({ label, directory }) => ({
          label,
          items: [{ autogenerate: { directory } }],
        })),
      ],
      plugins: [starlightLinksValidator()],
    }),
  ],
  vite: {
    /** Tailwind, with the app's theme imported in `src/styles/global.css`. */
    plugins: [tailwindcss()],
    /** No small file as a `data:` address: the CSP allows only the guide's own files. */
    build: { assetsInlineLimit: 0 },
  },
});
