/**
 * @file Astro configuration for the adiutor.dev website (sites/main/README.md).
 *
 * A static site: every page is HTML at build time, and nothing runs on the server. Styles and
 * images are always files of their own, never inlined, because the Content Security Policy allows
 * only the site's own files (`nginx/security-headers.conf`).
 * @see https://docs.astro.build/en/reference/configuration-reference/
 */
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

export default defineConfig({
  /** The address the sitemap, the canonical links and Open Graph build on. */
  site: 'https://adiutor.dev',
  /**
   * Keeps the HTML as written: compressing it drops the space between a line of text and a link
   * that starts the next line ("The\n<a>changelog</a>" became "Thechangelog").
   */
  compressHTML: false,
  /** Stylesheets as files: the CSP's `style-src 'self'` refuses inline styles. */
  build: { inlineStylesheets: 'never' },
  /** Writes `sitemap-index.xml` and `sitemap-0.xml`, which `robots.txt` points to. */
  integrations: [sitemap()],
  vite: {
    /** Tailwind, with the app's theme imported in `src/styles/global.css`. */
    plugins: [tailwindcss()],
    /** No small file as a `data:` address: the CSP allows only the site's own files. */
    build: { assetsInlineLimit: 0 },
  },
});
