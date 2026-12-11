/**
 * @file Checks that three of the guide's reference pages
 * (`sites/docs/src/content/docs/reference/`) name exactly what the code has,
 * so a new, renamed or removed one can't slip past them:
 * - **Environment variables:** the names in the page's tables headed
 *   "Variable" are the schema's variables (`src/lib/env-schema.ts`) and
 *   `.env.example`'s, plus those read outside the schema
 *   ({@link OUTSIDE_SCHEMA}), less those only for development and tests
 *   ({@link DEVELOPMENT_ONLY}).
 * - **Webhook events:** the names in the page's table headed "Event" are
 *   `WEBHOOK_EVENTS` (`src/lib/webhooks.ts`).
 * - **Emails:** the `<!-- email: … -->` keys that start the rows of the page's
 *   tables are the templates in `src/emails/`, with one key per kind in place
 *   of the template's own for the templates with a wording per kind
 *   ({@link PER_KIND_TEMPLATES}): `security-notice/<kind>` and
 *   `hours-notice/<kind>`.
 *
 * Tables and keys inside fenced code blocks don't count. The pages' format is
 * described for writers in `sites/docs/README.md` ("Writing a page").
 *
 * Usage: `pnpm sites:check-reference`; CI's static checks and `pnpm ci:local`
 * run it. It reads files only (no database and no `.env`), prints every
 * mismatch and fails when there is one.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { ENV_VARIABLES } from '../src/lib/env-schema';
import { HOURS_NOTICE_KINDS } from '../src/lib/hours';
import { SECURITY_NOTICE_KINDS } from '../src/lib/security-notice-kinds';
import { WEBHOOK_EVENTS } from '../src/lib/webhooks';

/** The repository's root, wherever the script is started from. */
const ROOT = path.join(import.meta.dirname, '..');

/** The folder of the guide's reference pages, from the root. */
const REFERENCE_DIR = 'sites/docs/src/content/docs/reference';

/** The folder of the email templates, from the root. */
const EMAILS_DIR = 'src/emails';

/**
 * The templates with a wording per kind, whose kinds are each an email of
 * their own on the page, as `<template>/<kind>`.
 */
const PER_KIND_TEMPLATES: Readonly<Record<string, readonly string[]>> = {
  'security-notice': SECURITY_NOTICE_KINDS,
  'hours-notice': HOURS_NOTICE_KINDS,
};

/**
 * Variables only for development and tests, which `docs/testing.md` and
 * `.env.example` cover instead of the guide (the page is for operators).
 */
const DEVELOPMENT_ONLY: readonly string[] = [
  'DATABASE_URL_TEST',
  'E2E_PORT',
  'E2E_TESTS',
  'EMAIL_INBOX_DIR',
  'EMAIL_OUTBOX_DIR',
];

/**
 * Variables the page lists although the schema doesn't read them: `next start`
 * and the Docker image's health check read `PORT` (`Dockerfile`), Vercel's
 * build migrates through `DATABASE_URL_UNPOOLED` when it's set (`vercel.json`),
 * and a build that isn't a release compiles in `ADIUTOR_COMMIT`
 * (`next.config.ts`), which the running app never reads.
 */
const OUTSIDE_SCHEMA: readonly string[] = ['PORT', 'DATABASE_URL_UNPOOLED', 'ADIUTOR_COMMIT'];

/** Where the format of the checked pages is described, for the messages. */
const FORMAT_HELP = 'sites/docs/README.md, "Writing a page"';

/** One way a page and the code disagree. */
interface Mismatch {
  /** The file to change: a page, by its file name, or this script. */
  page: string;
  /** What's wrong and what to do about it, as a sentence after the file's name. */
  problem: string;
}

/** What a check found: its mismatches, and how many names the page should hold. */
interface CheckResult {
  /** Every mismatch. */
  mismatches: Mismatch[];
  /** How many names the code has. */
  count: number;
}

/** What a message says about a name that's missing or unknown. */
interface Hints {
  /** What a name is, e.g. "variable". */
  what: string;
  /** How to list a missing name. */
  /**
   * How to list a missing one.
   *
   * @returns The advice.
   */
  toList: (name: string) => string;
  /** What to do about a name the code doesn't have, if more than removing it. */
  unknown?: string;
}

/**
 * Reads a reference page without its fenced code blocks, whose example
 * tables and keys must not count. Each line of a block becomes empty, so
 * nothing else moves.
 *
 * @param name - The page's file name, without its folder.
 * @returns Its Markdown outside code blocks, or `null` when the page is missing.
 */
function readPage(name: string): string | null {
  const file = path.join(ROOT, REFERENCE_DIR, name);
  if (!existsSync(file)) {
    return null;
  }
  let fence: string | null = null;
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => {
      const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence === null && marker) {
        fence = marker;
        return '';
      }
      if (fence !== null) {
        if (marker?.startsWith(fence)) {
          fence = null;
        }
        return '';
      }
      return line;
    })
    .join('\n');
}

/**
 * The mismatch for a page that isn't there.
 *
 * @param page - The page's file name.
 * @returns A mismatch saying where the check looked and what to update.
 */
function missingPage(page: string): Mismatch {
  return {
    page,
    problem: `is missing from ${REFERENCE_DIR}. If it moved or was renamed, update scripts/check-reference.ts.`,
  };
}

/**
 * Splits a Markdown table row into its cells' text.
 *
 * @param line - The row, e.g. "| `PORT` | 3000 | … |".
 * @returns Its cells, trimmed.
 */
function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Reads the first cell of every row of the tables whose first header cell is
 * the given one. Each such cell must hold a name alone, as one code span
 * (`` `NAME` ``).
 *
 * @param markdown - The page.
 * @param header - The first header cell that marks the tables to read.
 * @returns The names, in the page's order (a name listed twice, twice), and
 *   the cells that aren't a name alone.
 */
function firstColumnNames(
  markdown: string,
  header: string,
): { names: string[]; malformed: string[] } {
  const lines = markdown.split('\n');
  const names: string[] = [];
  const malformed: string[] = [];
  lines.forEach((line, index) => {
    const separator = lines[index + 1] ?? '';
    const startsTable = line.trim().startsWith('|') && /^\s*\|[\s:|-]+\|\s*$/.test(separator);
    if (!startsTable || cellsOf(line)[0] !== header) {
      return;
    }
    for (const row of lines.slice(index + 2)) {
      if (!row.trim().startsWith('|')) {
        break;
      }
      const cell = cellsOf(row)[0] ?? '';
      const name = /^`([^`]+)`$/.exec(cell)?.[1];
      if (name) {
        names.push(name);
      } else {
        malformed.push(cell);
      }
    }
  });
  return { names, malformed };
}

/**
 * Compares what a page names with what the code has.
 *
 * @param page - The page's file name, for the messages.
 * @param found - The names on the page, in its order.
 * @param expected - The names the code has.
 * @param hints - What the messages say a name is, and what to do.
 * @returns Each name missing, unknown or listed twice.
 */
function compare(
  page: string,
  found: readonly string[],
  expected: ReadonlySet<string>,
  hints: Hints,
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  const seen = new Set<string>();
  for (const name of found) {
    if (seen.has(name)) {
      mismatches.push({ page, problem: `lists the ${hints.what} "${name}" twice.` });
    } else if (!expected.has(name)) {
      const advice = hints.unknown ? ` ${hints.unknown}` : '';
      mismatches.push({
        page,
        problem: `lists "${name}", which isn't a ${hints.what} the code has: remove it.${advice}`,
      });
    }
    seen.add(name);
  }
  for (const name of expected) {
    if (!seen.has(name)) {
      mismatches.push({
        page,
        problem: `doesn't list the ${hints.what} "${name}": ${hints.toList(name)}.`,
      });
    }
  }
  return mismatches;
}

/**
 * The mismatches for first cells that aren't a name alone.
 *
 * @param page - The page's file name.
 * @param cells - The cells.
 * @param header - The header of the tables they're in.
 * @returns One mismatch per cell.
 */
function malformedCells(page: string, cells: readonly string[], header: string): Mismatch[] {
  return cells.map((cell) => ({
    page,
    problem: `has a row in a table headed "${header}" whose first cell isn't a name alone, as code: "${cell}". Move anything else to another cell.`,
  }));
}

/**
 * Checks the Environment variables page against the schema and `.env.example`.
 *
 * @returns The mismatches, and how many variables the page should list.
 */
function checkVariables(): CheckResult {
  const page = 'environment-variables.md';
  const example = [
    ...readFileSync(path.join(ROOT, '.env.example'), 'utf8').matchAll(/^([A-Z][A-Z0-9_]*)=/gm),
  ].map((match) => match[1] ?? '');
  const known = new Set([...ENV_VARIABLES, ...example]);
  const expected = new Set(
    [...known, ...OUTSIDE_SCHEMA].filter((name) => !DEVELOPMENT_ONLY.includes(name)),
  );
  const mismatches: Mismatch[] = DEVELOPMENT_ONLY.filter((name) => !known.has(name)).map(
    (name) => ({
      page: 'scripts/check-reference.ts',
      problem: `lists "${name}" in DEVELOPMENT_ONLY, but neither the schema nor .env.example has it any more: take it off that list.`,
    }),
  );
  const markdown = readPage(page);
  if (markdown === null) {
    return { mismatches: [...mismatches, missingPage(page)], count: expected.size };
  }
  const { names, malformed } = firstColumnNames(markdown, 'Variable');
  for (const name of names.filter((listed) => DEVELOPMENT_ONLY.includes(listed))) {
    mismatches.push({
      page,
      problem: `lists "${name}", which is only for development and tests: remove it (docs/testing.md and .env.example cover it).`,
    });
  }
  mismatches.push(
    ...malformedCells(page, malformed, 'Variable'),
    ...compare(
      page,
      names.filter((name) => !DEVELOPMENT_ONLY.includes(name)),
      expected,
      {
        what: 'variable',
        /**
         * How to list a missing one.
         *
         * @returns The advice.
         */
        toList: () =>
          `add a row for it to a table headed "Variable", the name alone as code in its first cell (see ${FORMAT_HELP})`,
        unknown:
          'If something outside the schema reads it, add it to OUTSIDE_SCHEMA in scripts/check-reference.ts instead.',
      },
    ),
  );
  return { mismatches, count: expected.size };
}

/**
 * Checks the Webhook events page against `WEBHOOK_EVENTS`.
 *
 * @returns The mismatches, and how many events the page should list.
 */
function checkWebhookEvents(): CheckResult {
  const page = 'webhook-events.md';
  const expected = new Set<string>(WEBHOOK_EVENTS);
  const markdown = readPage(page);
  if (markdown === null) {
    return { mismatches: [missingPage(page)], count: expected.size };
  }
  const { names, malformed } = firstColumnNames(markdown, 'Event');
  return {
    mismatches: [
      ...malformedCells(page, malformed, 'Event'),
      ...compare(page, names, expected, {
        what: 'webhook event',
        /**
         * How to list a missing one.
         *
         * @returns The advice.
         */
        toList: () =>
          `add a row for it to the table headed "Event", the event's key alone as code in its first cell (see ${FORMAT_HELP})`,
      }),
    ],
    count: expected.size,
  };
}

/**
 * Checks the Emails page against the templates and the kinds of security notice.
 *
 * @returns The mismatches, and how many emails the page should list.
 */
function checkEmails(): CheckResult {
  const page = 'emails.md';
  const templates = readdirSync(path.join(ROOT, EMAILS_DIR))
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
    .map((file) => file.replace(/\.tsx$/, ''));
  const expected = new Set(
    templates.flatMap((template) => {
      const kinds = PER_KIND_TEMPLATES[template];
      return kinds ? kinds.map((kind) => `${template}/${kind}`) : [template];
    }),
  );
  const markdown = readPage(page);
  if (markdown === null) {
    return { mismatches: [missingPage(page)], count: expected.size };
  }
  const keyPattern = /<!--\s*email:\s*(\S+)\s*-->/;
  const rowPattern = new RegExp(`^\\s*\\|\\s*${keyPattern.source}`);
  const found: string[] = [];
  const mismatches: Mismatch[] = [];
  for (const line of markdown.split('\n')) {
    const key = keyPattern.exec(line)?.[1];
    if (key && rowPattern.test(line)) {
      found.push(key);
    } else if (key) {
      mismatches.push({
        page,
        problem: `has the key "${key}" somewhere other than the start of a table row, where it doesn't count: move it to the start of its email's row.`,
      });
    }
  }
  mismatches.push(
    ...compare(page, found, expected, {
      what: 'email',
      /**
       * How to list a missing one.
       *
       * @param name - Its key.
       * @returns The advice.
       */
      toList: (name) => `start its row with <!-- email: ${name} --> (see ${FORMAT_HELP})`,
    }),
  );
  return { mismatches, count: expected.size };
}

const variables = checkVariables();
const events = checkWebhookEvents();
const emails = checkEmails();
const mismatches = [...variables.mismatches, ...events.mismatches, ...emails.mismatches];

if (mismatches.length > 0) {
  console.error(`The guide's reference pages (${REFERENCE_DIR}) don't match the code:`);
  for (const { page, problem } of mismatches) {
    console.error(`- ${page} ${problem}`);
  }
  console.error(
    `\nUpdate the page in the same change as the code. The pages' format: ${FORMAT_HELP}.`,
  );
  process.exitCode = 1;
} else {
  console.info(
    `The guide's reference pages match the code: ${variables.count} environment variables, ${events.count} webhook events and ${emails.count} emails.`,
  );
}
