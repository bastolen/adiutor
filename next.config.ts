/**
 * @file Next.js configuration for Adiutor.
 *
 * @see https://nextjs.org/docs/app/api-reference/config/next-config-js
 */
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';
import createNextIntlPlugin from 'next-intl/plugin';

import { COMMIT_PATTERN } from './src/lib/build-info';
import { IMAGE_FILE_POLICY } from './src/lib/request/csp';

/**
 * Security headers sent with every response. The Content Security Policy for
 * pages isn't here: it needs a fresh nonce per request, so the proxy sets it
 * (`src/proxy.ts`, `src/lib/request/csp.ts`).
 */
const securityHeaders = [
  /** Never shown inside another site's frame (clickjacking); `frame-ancestors` for older browsers. */
  { key: 'X-Frame-Options', value: 'DENY' },
  /** Files are only used as the type the server says. */
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  /** Other sites see only the origin, never paths (invite links carry tokens). */
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  /** Browser features the app doesn't use are off; passkeys work on this site only. */
  {
    key: 'Permissions-Policy',
    value:
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
  },
  /** HTTPS only for two years, subdomains included (browsers ignore it over plain HTTP). */
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

/**
 * Project-wide Next.js settings.
 */
const nextConfig: NextConfig = {
  /** Don't announce the framework in an `X-Powered-By` header. */
  poweredByHeader: false,

  /**
   * Hides Next.js's development indicator (the round "N"): in every corner it
   * covers one of the app's controls (the menu button on phones, the
   * sidebar's account button, the theme and language button). Compile and
   * runtime errors still show. Development only.
   */
  devIndicators: false,

  /**
   * Adds the security headers to every response, and a fixed Content
   * Security Policy to the static files the proxy skips.
   *
   * @returns The header rules.
   */
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // The logos and icons the proxy doesn't handle: nothing in them may run, even in an SVG
      // opened directly.
      ...['/brand/:path*', '/favicon.ico'].map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: IMAGE_FILE_POLICY }],
      })),
    ];
  },

  /**
   * Sends `/favicon.ico` to the brand's icon (`src/app/branding/favicon/`),
   * which is Adiutor's own until a staff Admin uploads a logo or an icon
   * (decision 0052). The proxy skips the path, so tools that ask for it
   * without reading the page get the icon, signed in or not.
   *
   * @returns The rewrite rules.
   */
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/branding/favicon' }];
  },

  /** Enables Cache Components (part of the create-next-app defaults). */
  cacheComponents: true,

  /**
   * Addresses that moved. The Requests report was `/admin/reports/requests`
   * until it became the first tab of Reports (`/admin/reports`); its
   * company, type and month come along in the query.
   *
   * @returns The redirect rules.
   */
  async redirects() {
    return [{ source: '/admin/reports/requests', destination: '/admin/reports', permanent: true }];
  },

  /**
   * Packages loaded by Node.js itself rather than bundled: PDFium's wrapper
   * reads its WebAssembly file from beside it, which the previews of attached
   * PDFs resolve at run time (`src/server/previews/pdf-wasm.ts`). sharp is on
   * Next.js's own list already.
   */
  serverExternalPackages: ['@embedpdf/pdfium'],

  /**
   * PDFium's WebAssembly, which `pdf-wasm.ts` finds at run time through the
   * package's own path, for the traces of the routes that draw previews: the
   * upload, the jobs' endpoint and the Jobs page (which runs a job now).
   * Without it, a deployment that ships only traced files (Vercel) would draw
   * no PDF.
   */
  outputFileTracingIncludes: Object.fromEntries(
    ['/api/attachments', '/api/jobs', '/admin/logs/jobs'].map((route) => [
      route,
      [
        './node_modules/@embedpdf/pdfium/package.json',
        './node_modules/@embedpdf/pdfium/dist/pdfium.wasm',
      ],
    ]),
  ),

  /** Enables Partial Prefetching (part of the create-next-app defaults). */
  partialPrefetching: true,

  experimental: {
    /**
     * A server action's request may be up to 2 MB, past Next's 1 MB: room for
     * a logo or icon of up to 1 MB (`BRAND_IMAGE_MAX_MB`) with its form's
     * overhead. The proxy already reads bodies of up to 10 MB, so this opens
     * nothing new; each action checks its own input.
     */
    serverActions: { bodySizeLimit: '2mb' },

    /**
     * In development, Next.js checks every navigation for instant loading in
     * the background, rendering each page again in a worker. That makes a
     * breakpoint in a Server Component stop many times per page load, so the
     * server's debug configurations in `.vscode/launch.json` set
     * `SKIP_INSTANT_VALIDATION` to only check pages that ask for it
     * (`'manual-warning'`). Everywhere else this is Next's default
     * (`'warning'`). See "Debugging in VS Code" in docs/development.md.
     */
    instantInsights: {
      validationLevel: process.env.SKIP_INSTANT_VALIDATION ? 'manual-warning' : 'warning',
    },
  },

  /** Turbopack settings for the dev server and build. */
  turbopack: {
    rules: {
      /**
       * Runs Tailwind CSS on stylesheets.
       *
       * Limited to plain global CSS: re-typing CSS Modules as `*.css` strips
       * their scoped class names, so `.module.*` files are skipped.
       */
      '*.css': {
        condition: { not: { path: /\.module\./ } },
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

/**
 * Adds next-intl: points it at the per-request configuration (the
 * request's language and messages, see docs/i18n.md).
 */
const withNextIntl = createNextIntlPlugin('./src/lib/i18n/request.ts');

/**
 * The commit a development build is made from (decision 0067): the build
 * variable `ADIUTOR_COMMIT` (the Docker image's build argument, or set for
 * `pnpm build`). Given one, the app is named by that commit; without one
 * it's a release, named by its version. Never read from `.git`, so neither
 * the build nor the image needs it.
 *
 * @returns The hash in lower case, or `''` for a release.
 * @throws {Error} When the value isn't a commit hash, so a mistake in a build
 *   command stops the build instead of showing a wrong commit.
 */
function buildCommit(): string {
  // An empty build argument (the Dockerfile's default) counts as none.
  const given = (process.env.ADIUTOR_COMMIT ?? '').trim();
  if (given === '') {
    return '';
  }
  if (!COMMIT_PATTERN.test(given)) {
    // Without the value, in case something else was pasted in, into a public build log.
    throw new Error('ADIUTOR_COMMIT must be a commit hash (7 to 40 hexadecimal characters).');
  }
  return given.toLowerCase();
}

/**
 * The configuration for each phase. Building and the dev server compile a
 * development build's commit into the server's code (`compiler.defineServer`, never a browser
 * bundle; read through `src/server/build-info.ts`). Starting a build reads
 * nothing of it, so a variable set at run time can neither stop the app nor
 * change what it shows.
 *
 * @param phase - What Next.js is loading the configuration for.
 * @returns The configuration.
 */
export default function config(phase: string): NextConfig {
  const compiles = phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER;
  return withNextIntl({
    ...nextConfig,
    compiler: { defineServer: { ADIUTOR_BUILD_COMMIT: compiles ? buildCommit() : '' } },
  });
}
