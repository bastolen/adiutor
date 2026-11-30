/**
 * @file Checks a built site against the Content Security Policy in its nginx config, so a build
 * that the live site would block fails here instead (sites/README.md).
 *
 * Usage: `node scripts/check-csp.mjs <main|docs>`, run by `pnpm build`. It reads every HTML page
 * of the build and fails when:
 * - an inline `<script>` (JavaScript, not JSON data) has no hash in the CSP's `script-src`;
 * - the CSP still lists a script hash that no page uses (a leftover from an older build);
 * - a `<style>` element or a `style="…"` attribute appears where the CSP doesn't allow it;
 * - an element has an `on…="…"` handler, which a CSP without `'unsafe-hashes'` never runs.
 * A script the CSP doesn't allow yet is shown with its code, to be read before its hash is added;
 * when hashes are missing or stale, it then prints the `script-src` that would match the build.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { nginxHeaders, SITES } from './serve.mjs';

/** Script types a browser runs as JavaScript: the ones the CSP's `script-src` governs. */
const JAVASCRIPT_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);

/**
 * The CSP's directives, by name, from a site's `security-headers.conf`.
 *
 * @param {string} file The site's `security-headers.conf`.
 * @returns {Promise<Map<string, string[]>>} Each directive's sources.
 */
async function readPolicy(file) {
  // Read as the preview server reads it, so the checks in the browser test this same policy.
  const policy = (await nginxHeaders(file))['Content-Security-Policy'];
  if (policy === undefined) {
    throw new Error(
      `${file} has no Content-Security-Policy header sent with every response (add_header … always;).`,
    );
  }
  return new Map(
    policy
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .filter(([name]) => name !== undefined && name !== '')
      .map(([name, ...sources]) => [name ?? '', sources]),
  );
}

/**
 * The sources a directive allows, falling back the way browsers do (`style-src-attr` to
 * `style-src` to `default-src`).
 *
 * @param {Map<string, string[]>} policy The CSP's directives.
 * @param {string[]} names The directive and its fallbacks, most specific first.
 * @returns {string[]} The sources of the first directive the policy has.
 */
function sourcesOf(policy, names) {
  const name = names.find((candidate) => policy.has(candidate));
  return name === undefined ? [] : (policy.get(name) ?? []);
}

/**
 * Every HTML file under a folder.
 *
 * @param {string} dir The build folder.
 * @returns {Promise<string[]>} The files' paths.
 */
async function htmlFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * The CSP hash of an inline script or style: `'sha256-…'` of its exact text.
 *
 * @param {string} text The element's content.
 * @returns {string} The hash as a CSP source.
 */
function cspHash(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

/**
 * Checks one site's build and reports what the CSP would block.
 *
 * @param {string} site `main` or `docs`.
 * @returns {Promise<string[]>} The problems found; none means the build passes.
 */
export async function checkCsp(site) {
  const config = SITES[site];
  if (config === undefined) {
    throw new Error(`Unknown site "${site}": use one of ${Object.keys(SITES).join(', ')}.`);
  }
  const policy = await readPolicy(config.nginx);
  const scriptSources = sourcesOf(policy, ['script-src-elem', 'script-src', 'default-src']);
  const styleElementSources = sourcesOf(policy, ['style-src-elem', 'style-src', 'default-src']);
  const styleAttributeSources = sourcesOf(policy, ['style-src-attr', 'style-src', 'default-src']);
  const allowedScriptHashes = new Set(scriptSources.filter((source) => source.startsWith("'sha")));

  /** @type {string[]} */
  const problems = [];
  /** @type {Set<string>} */
  const usedScriptHashes = new Set();
  /**
   * The inline scripts the CSP doesn't allow yet, by hash: the pages they're on and their code,
   * which the report shows, so nobody allows a script they haven't read.
   *
   * @type {Map<string, { pages: string[], content: string }>}
   */
  const unknownScripts = new Map();
  const files = await htmlFiles(config.dist);

  await Promise.all(
    files.map(async (file) => {
      const html = await readFile(file, 'utf8');
      const page = path.relative(config.dist, file);

      for (const [, attributes = '', content = ''] of html.matchAll(
        /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
      )) {
        const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attributes)?.[1]?.toLowerCase() ?? '';
        if (!/\bsrc\s*=/i.test(attributes) && JAVASCRIPT_TYPES.has(type)) {
          const hash = cspHash(content);
          usedScriptHashes.add(hash);
          if (!allowedScriptHashes.has(hash)) {
            const unknown = unknownScripts.get(hash) ?? { pages: [], content };
            unknown.pages.push(page);
            unknownScripts.set(hash, unknown);
          }
        }
      }

      for (const [, content = ''] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
        const hash = cspHash(content);
        if (
          !styleElementSources.includes("'unsafe-inline'") &&
          !styleElementSources.includes(hash)
        ) {
          problems.push(`${page}: a <style> element (${hash}) the CSP's style-src blocks.`);
        }
      }

      for (const [tag] of html.matchAll(/<[a-z][a-z0-9-]*\b[^>]*>/gi)) {
        if (/\sstyle\s*=/i.test(tag) && !styleAttributeSources.includes("'unsafe-inline'")) {
          problems.push(`${page}: a style attribute the CSP blocks: ${tag.slice(0, 120)}`);
        }
        if (/\son[a-z]+\s*=/i.test(tag)) {
          problems.push(`${page}: an on… handler the CSP never runs: ${tag.slice(0, 120)}`);
        }
      }
    }),
  );

  for (const [hash, { pages, content }] of unknownScripts) {
    const [firstPage = ''] = pages.toSorted();
    const code = content.replace(/\s+/g, ' ').trim();
    problems.push(
      `An inline script whose hash ${hash} isn't in script-src, on ${pages.length} page(s) such as ${firstPage}. Read it before allowing it: ${code.slice(0, 300)}${code.length > 300 ? ' …' : ''}`,
    );
  }
  const staleHashes = [...allowedScriptHashes].filter((hash) => !usedScriptHashes.has(hash));
  for (const hash of staleHashes) {
    problems.push(`script-src lists ${hash}, which no page uses any more.`);
  }
  if (problems.length > 0 && (staleHashes.length > 0 || usedScriptHashes.size > 0)) {
    const others = scriptSources.filter(
      (source) => !source.startsWith("'sha") && source !== "'none'",
    );
    problems.push(
      `Once every new script above is read and wanted, a script-src that matches this build: script-src ${[...others, ...[...usedScriptHashes].toSorted()].join(' ')}`,
    );
  }
  return problems;
}

/** Checks the site named on the command line and sets the exit code. */
async function main() {
  const [site] = process.argv.slice(2);
  if (site === undefined) {
    console.error('Usage: node scripts/check-csp.mjs <main|docs>');
    process.exitCode = 1;
    return;
  }
  const problems = await checkCsp(site);
  if (problems.length > 0) {
    console.error(`The ${site} build doesn't match its Content Security Policy:`);
    for (const problem of problems) {
      console.error(`- ${problem}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`The ${site} build matches its Content Security Policy.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
