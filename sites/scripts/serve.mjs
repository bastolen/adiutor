/**
 * @file Serves a built site on localhost the way its nginx config serves it (sites/README.md), so a
 * page that the Content Security Policy would break shows it before an upload.
 *
 * Usage: `pnpm serve main` or `pnpm serve docs` (after `pnpm build`), with `--port <number>` to pick
 * another port. Every response carries the headers from the site's `nginx/security-headers.conf`,
 * except the two that only make sense over HTTPS: HSTS, and the CSP's `upgrade-insecure-requests`,
 * which would send localhost's requests to an `https://` address nothing answers. Paths resolve
 * like the site's `try_files` (`$uri $uri/`, and `$uri.html` for the guide), files starting with a
 * dot stay hidden (except `.well-known`), and an address that doesn't exist, or the 404 page's own
 * (`internal` in nginx), gets the site's `404.html` with a 404.
 */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The sites folder, next to this script's folder. */
const SITES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The sites this serves: each one's build folder, nginx headers file, default port, and whether
 * its `try_files` also tries `$uri.html`, as the guide's nginx does.
 *
 * @type {Record<string, { dist: string, nginx: string, port: number, triesHtml: boolean }>}
 */
export const SITES = {
  main: {
    dist: path.join(SITES_DIR, 'main', 'dist'),
    nginx: path.join(SITES_DIR, 'main', 'nginx', 'security-headers.conf'),
    port: 4410,
    triesHtml: false,
  },
  docs: {
    dist: path.join(SITES_DIR, 'docs', 'dist'),
    nginx: path.join(SITES_DIR, 'docs', 'nginx', 'security-headers.conf'),
    port: 4420,
    triesHtml: true,
  },
};

/**
 * Content types by file extension, for what the sites contain.
 *
 * @type {Record<string, string>}
 */
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pagefind': 'application/octet-stream',
};

/**
 * Reads the headers a site's nginx file adds to every response, error pages included: the
 * `add_header Name "value" always;` lines. A header without `always` isn't sent with a 404, so it
 * isn't read either, and the checks that need it fail (`check-csp.mjs`).
 *
 * @param {string} file The site's `security-headers.conf`.
 * @returns {Promise<Record<string, string>>} The headers, by name, as nginx sends them.
 */
export async function nginxHeaders(file) {
  const config = await readFile(file, 'utf8');
  /** @type {Record<string, string>} */
  const headers = {};
  const lines = config.matchAll(/^\s*add_header\s+(\S+)\s+"([^"]*)"\s+always;/gm);
  for (const [, name, value] of lines) {
    if (name !== undefined && value !== undefined) {
      headers[name] = value;
    }
  }
  return headers;
}

/**
 * The headers to send on localhost: the site's nginx headers ({@link nginxHeaders}), leaving out
 * what only applies over HTTPS.
 *
 * @param {string} file The site's `security-headers.conf`.
 * @returns {Promise<Record<string, string>>} The headers, by name.
 */
export async function headersFromNginx(file) {
  const { 'Strict-Transport-Security': hsts, ...headers } = await nginxHeaders(file);
  const policy = headers['Content-Security-Policy'];
  if (policy !== undefined) {
    headers['Content-Security-Policy'] = policy
      .split(';')
      .map((directive) => directive.trim())
      .filter((directive) => directive !== '' && directive !== 'upgrade-insecure-requests')
      .join('; ');
  }
  return headers;
}

/**
 * Whether a path names a file nginx would serve: inside the build folder, and no part of it
 * starting with a dot, except `.well-known`.
 *
 * @param {string} root The build folder.
 * @param {string} file The resolved path.
 * @returns {boolean} Whether it may be served.
 */
function mayServe(root, file) {
  const relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return false;
  }
  return relative.split(path.sep).every((part) => !part.startsWith('.') || part === '.well-known');
}

/**
 * Finds the file for a request's path like the site's nginx: `try_files $uri $uri/`, then
 * `$uri.html` where the site tries it, and never the 404 page itself, which nginx keeps
 * `internal`.
 *
 * @param {string} root The build folder.
 * @param {string} pathname The request's decoded path.
 * @param {boolean} triesHtml Whether to try `$uri.html` too.
 * @returns {Promise<string | undefined>} The file, or nothing when there's none.
 */
async function resolveFile(root, pathname, triesHtml) {
  const base = path.join(root, pathname);
  const notFoundPage = path.join(root, '404.html');
  const candidates = [base, path.join(base, 'index.html'), ...(triesHtml ? [`${base}.html`] : [])]
    .filter((candidate) => mayServe(root, candidate))
    .filter((candidate) => candidate !== notFoundPage);
  // A missing candidate isn't an error: it's skipped, and the first file that exists wins.
  const found = await Promise.all(
    candidates.map((candidate) => stat(candidate).catch(() => undefined)),
  );
  return candidates.find((_, index) => found[index]?.isFile());
}

/**
 * Starts serving a built site.
 *
 * @param {string} site `main` or `docs`.
 * @param {number} [port] The port; the site's own by default.
 * @returns {Promise<import('node:http').Server>} The running server.
 */
export async function serve(site, port) {
  const config = SITES[site];
  if (config === undefined) {
    throw new Error(`Unknown site "${site}": use one of ${Object.keys(SITES).join(', ')}.`);
  }
  const { dist } = config;
  const distStat = await stat(dist).catch(() => undefined);
  if (!distStat?.isDirectory()) {
    throw new Error(
      `${path.relative(SITES_DIR, dist)} doesn't exist yet: run \`pnpm build\` first.`,
    );
  }
  const headers = await headersFromNginx(config.nginx);

  const server = createServer((request, response) => {
    /**
     * Answers with a file and the site's headers.
     *
     * @param {string} file The file to send.
     * @param {number} status The status code.
     */
    const send = (file, status) => {
      response.writeHead(status, {
        ...headers,
        'Content-Type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      createReadStream(file).pipe(response);
    };

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400, headers).end();
      return;
    }
    resolveFile(dist, pathname, config.triesHtml)
      .then((file) => {
        if (file !== undefined) {
          send(file, 200);
          return;
        }
        send(path.join(dist, '404.html'), 404);
      })
      .catch(() => {
        response.writeHead(500, headers).end();
      });
  });

  const chosenPort = port ?? config.port;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(chosenPort, '127.0.0.1', () => resolve(undefined));
  });
  console.log(`Serving ${site} at http://localhost:${chosenPort} with its nginx headers.`);
  return server;
}

/** Reads the command line and starts the server, when this file runs as a script. */
async function main() {
  const [site, ...rest] = process.argv.slice(2);
  const portIndex = rest.indexOf('--port');
  const port = portIndex === -1 ? undefined : Number(rest[portIndex + 1]);
  if (site === undefined || (port !== undefined && !Number.isInteger(port))) {
    console.error('Usage: pnpm serve <main|docs> [--port <number>]');
    process.exitCode = 1;
    return;
  }
  await serve(site, port);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
