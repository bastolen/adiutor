/**
 * @file What each step of making a copy collects (decisions 0102 and 0103):
 * the company's requests a few at a time, then its projects and their tasks
 * (`collect-projects.ts`), its people, its reserved hours, and last what the
 * copy is. Everything is read through the services the company's own pages
 * use, as the copy's reader (`reader.ts`): an Admin of the company for its
 * copy, a staff Admin for the staff's.
 */
import type { CompanyCopyKind, CompanyCopyStage } from '@/lib/company-copy';
import { csvCell, csvSeparator, type CsvValue, toCsv } from '@/lib/csv';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import { formatRequestNumber } from '@/lib/requests';
import type { Paged } from '@/lib/tables/table-state';

import type { Actor } from '../actor';
import { type PresentContext, readCompanyHours } from '../api';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { type CompanyTimeRow, listCompanyTime } from '../hours';
import { listMembers } from '../people/members';
import { listStaff } from '../people/staff';
import {
  getRequest,
  listRequestNumbers,
  type RequestDetail,
  type RequestPerson,
} from '../requests';
import collectProjects from './collect-projects';
import type { NewEntry } from './parts';
import requestEntries, { jsonFile } from './request-json';

/** How many requests one step reads at most. */
export const REQUESTS_PER_STEP = 25;

/** After how long a step stops taking another request, in milliseconds. */
const STEP_MS = 10_000;

/** How many entries of a request's conversation are read at a time. */
const ENTRIES_PER_READ = 200;

/** How many rows of a table are read at a time: its largest page. */
const ROWS_PER_READ = 100;

/** What a step knows about the copy it works on. */
export interface CopyToMake {
  /** Whose copy it is. */
  kind: CompanyCopyKind;
  /** Who reads: the copy's reader, never whoever asked. */
  reader: Actor;
  /** The company. */
  company: { id: string; name: string; slug: string };
  /** When the copy was asked for. */
  askedAt: Date;
  /**
   * The number to go on after: a request's, or in the projects stage a task's in `projectKey`;
   * 0 at the start.
   */
  after: number;
  /** In the projects stage, the project the step works on; `null` to start with the first. */
  projectKey: string | null;
  /** The language of whoever asked, for the lists' headings. */
  locale: Locale;
  /** The staff's name, for someone on their side without a name. */
  staffName: string;
  /** Where links point, and the numbers' prefix. */
  context: PresentContext;
}

/** What a step collected, and where the next one goes on. */
export interface Collected {
  /** What to put in the copy. */
  entries: NewEntry[];
  /** How many requests are among it. */
  requests: number;
  /** How many tasks are among it; none when left out. */
  tasks?: number;
  /** The next step, or `null` when the copy is complete. */
  next: { stage: CompanyCopyStage; after: number; projectKey?: string } | null;
}

/**
 * Reads what one stage of a copy holds.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns What it collected.
 */
type Collector = (ctx: ServiceContext, copy: CopyToMake) => Promise<Collected>;

/**
 * Whether an error says that something isn't there for the reader (any
 * more): it was deleted meanwhile, or is turned off.
 *
 * @param error - The error.
 * @returns Whether it's that.
 */
function isGone(error: unknown): boolean {
  return error instanceof ServiceError && error.code === 'not_found';
}

/**
 * Reads every page of a table.
 *
 * @param read - Reads one page, from 1.
 * @returns Every row once, also when rows moved between pages meanwhile.
 */
async function everyRow<T extends { id: string }>(
  read: (page: number) => Promise<Paged<T>>,
): Promise<T[]> {
  const rows = new Map<string, T>();
  for (let page = 1; ; page += 1) {
    // eslint-disable-next-line no-await-in-loop -- One page after the other keeps the memory and the database's load small.
    const found = await read(page);
    found.items.forEach((row) => rows.set(row.id, row));
    if (page * found.size >= found.total) {
      return [...rows.values()];
    }
  }
}

/**
 * A moment for a spreadsheet: `2026-12-21 14:03`, in UTC, as the heading says.
 *
 * @param at - The moment.
 * @returns The text.
 */
function utcMinute(at: Date): string {
  return at.toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * Reads a request with its whole conversation.
 *
 * @param ctx - Service context.
 * @param reader - The copy's reader.
 * @param number - The request's number.
 * @returns The request and every entry the reader may see, the oldest first; `null` when it was
 *   deleted since it was listed.
 */
async function wholeRequest(ctx: ServiceContext, reader: Actor, number: number) {
  try {
    const request = await getRequest(ctx, reader, String(number), {
      window: { offset: 0, limit: ENTRIES_PER_READ },
    });
    const { entries } = request;
    const total = entries.length + request.earlierEntries;
    while (entries.length < total) {
      // eslint-disable-next-line no-await-in-loop -- The next entries, once the ones before are read.
      const more = await getRequest(ctx, reader, String(number), {
        window: { offset: entries.length, limit: ENTRIES_PER_READ },
      });
      if (more.entries.length === 0) {
        break;
      }
      entries.push(...more.entries);
    }
    return { request, entries };
  } catch (error) {
    if (isGone(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * A request's row in `requests.csv`.
 *
 * @param copy - The copy.
 * @param request - The request.
 * @returns The cells.
 */
function requestRow(copy: CopyToMake, request: RequestDetail): CsvValue[] {
  const { locale } = copy;
  const t = translator(locale, 'requests');
  /**
   * Someone's name, or their side's when they have none.
   *
   * @param person - The person.
   * @returns The name.
   */
  const nameOf = (person: RequestPerson) =>
    person.name ?? (person.side === 'staff' ? copy.staffName : copy.company.name);
  return [
    formatRequestNumber(copy.context.prefix, request.number),
    request.title,
    request.typeName,
    // Worded for nobody in particular: "Waiting for the company".
    t('status', { status: request.status, audience: 'staff' }),
    nameOf(request.raisedBy),
    request.assignees.map(nameOf).join(', '),
    utcMinute(request.createdAt),
    utcMinute(request.lastActivityAt),
    request.files.length,
  ];
}

/**
 * The next requests, each with its conversation and files, and their rows in
 * the list. The first step also writes the list's headings, so there's a
 * list when the company has no requests.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns What it collected.
 */
const collectRequests: Collector = async (ctx, copy) => {
  const until = Date.now() + STEP_MS;
  const numbers = await listRequestNumbers(ctx, copy.reader, {
    company: copy.company.id,
    after: copy.after,
    limit: REQUESTS_PER_STEP,
  });
  const entries: NewEntry[] = [];
  const rows: CsvValue[][] = [];
  const { locale } = copy;
  let { after } = copy;
  let read = 0;
  for (const number of numbers) {
    if (read > 0 && Date.now() >= until) {
      break;
    }
    // eslint-disable-next-line no-await-in-loop -- One request at a time: each makes many queries of its own.
    const found = await wholeRequest(ctx, copy.reader, number);
    if (found) {
      entries.push(...requestEntries(copy.context, found.request, found.entries, copy.company.id));
      rows.push(requestRow(copy, found.request));
    }
    after = number;
    read += 1;
  }

  const separator = csvSeparator(locale);
  const t = translator(locale, 'companies.data.file');
  const list =
    copy.after === 0
      ? toCsv(
          [
            [
              t('number'),
              t('title'),
              t('type'),
              t('status'),
              t('raisedBy'),
              t('assignedTo'),
              t('raisedAt'),
              t('lastActivityAt'),
              t('files'),
            ],
            ...rows,
          ],
          separator,
        )
      : // More of the same file: its rows alone, without another start.
        rows.map((row) => `${row.map(csvCell).join(separator)}\r\n`).join('');
  if (list !== '') {
    entries.push({ path: 'requests.csv', content: list });
  }
  const complete = read === numbers.length && numbers.length < REQUESTS_PER_STEP;
  return {
    entries,
    requests: rows.length,
    next: complete ? { stage: 'projects', after: 0 } : { stage: 'requests', after },
  };
};

/**
 * For the staff's copy (decision 0103), the staff by name and staff role, never their email
 * addresses: `staff.json` and `staff.csv`.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns The entries; none for the company's copy.
 */
async function staffEntries(ctx: ServiceContext, copy: CopyToMake): Promise<NewEntry[]> {
  if (copy.kind !== 'staff') {
    return [];
  }
  const { locale } = copy;
  const staff = await everyRow(async (page) => {
    const found = await listStaff(ctx, copy.reader, { page, size: ROWS_PER_READ });
    return { ...found, items: found.items.map((member) => ({ ...member, id: member.userId })) };
  });
  const t = translator(locale, 'companies.data.file');
  const tRoles = translator(locale, 'roles');
  return [
    {
      path: 'staff.json',
      content: jsonFile(
        staff.map(({ name, role, deactivatedAt }) => ({
          name,
          role,
          deactivated: deactivatedAt !== null,
        })),
      ),
    },
    {
      path: 'staff.csv',
      content: toCsv(
        [
          [t('name'), t('role'), t('deactivated')],
          ...staff.map(({ name, role, deactivatedAt }) => [
            name,
            tRoles(`${role}.label`),
            deactivatedAt === null ? t('no') : t('yes'),
          ]),
        ],
        csvSeparator(locale),
      ),
    },
  ];
}

/**
 * The people at the company, as its Users tab lists them to its Admins, and
 * for the staff's copy the staff too.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns What it collected.
 */
const collectPeople: Collector = async (ctx, copy) => {
  const { locale } = copy;
  const people = await everyRow((page) =>
    listMembers(ctx, copy.reader, copy.company.id, { page, size: ROWS_PER_READ }),
  );
  const staff = await staffEntries(ctx, copy);
  const t = translator(locale, 'companies.data.file');
  const tRoles = translator(locale, 'roles');
  return {
    entries: [
      ...staff,
      {
        path: 'people.json',
        content: jsonFile(
          people.map(({ name, email, role, createdAt }) => ({
            name,
            email,
            role,
            joinedAt: createdAt.toISOString(),
          })),
        ),
      },
      {
        path: 'people.csv',
        content: toCsv(
          [
            [t('name'), t('email'), t('role'), t('joinedAt')],
            ...people.map(({ name, email, role, createdAt }) => [
              name,
              email,
              tRoles(`${role}.label`),
              utcMinute(createdAt),
            ]),
          ],
          csvSeparator(locale),
        ),
      },
    ],
    requests: 0,
    next: { stage: 'hours', after: 0 },
  };
};

/**
 * A row of `time.csv`.
 *
 * @param copy - The copy.
 * @param row - The logged time.
 * @returns The cells.
 */
function timeRow(copy: CopyToMake, row: CompanyTimeRow): CsvValue[] {
  const { locale } = copy;
  const t = translator(locale, 'companies.data.file');
  return [
    row.day,
    // A request that was deleted for good left its time, without its number or title.
    row.requestNumber === null ? null : formatRequestNumber(copy.context.prefix, row.requestNumber),
    row.requestTitle ?? t('deletedRequest'),
    row.worker ?? copy.staffName,
    row.minutes,
    row.counts ? t('yes') : t('no'),
    row.description,
  ];
}

/**
 * The company's reserved hours and its logged time as the copy's reader sees
 * them: for the company's copy as its Hours tab shows them to its Admins
 * (nothing before it has a bundle), for the staff's copy as the staff see
 * them, notes of bundles and time that doesn't count included; nothing while
 * logging time is off.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns What it collected.
 */
const collectHours: Collector = async (ctx, copy) => {
  const { locale } = copy;
  const next = { stage: 'about', after: 0 } as const;
  try {
    const { data } = await readCompanyHours(ctx, copy.reader, copy.company.id);
    const time = await everyRow((page) =>
      listCompanyTime(
        ctx,
        copy.reader,
        { company: copy.company.id },
        { dir: 'asc', page, size: ROWS_PER_READ },
      ).then((found) => found.time),
    );
    const t = translator(locale, 'companies.data.file');
    return {
      entries: [
        {
          path: 'hours.json',
          content: jsonFile({
            ...data,
            // Which view of the hours this is: `about.json` says whose copy it is.
            audience: undefined,
            time: time.map((row) => ({
              id: row.id,
              day: row.day,
              request:
                row.requestNumber === null
                  ? null
                  : formatRequestNumber(copy.context.prefix, row.requestNumber),
              worker: row.worker,
              minutes: row.minutes,
              counts: row.counts,
              description: row.description,
            })),
          }),
        },
        {
          path: 'time.csv',
          content: toCsv(
            [
              [
                t('day'),
                t('request'),
                t('title'),
                t('workedBy'),
                t('minutes'),
                t('counts'),
                t('description'),
              ],
              ...time.map((row) => timeRow(copy, row)),
            ],
            csvSeparator(locale),
          ),
        },
      ],
      requests: 0,
      next,
    };
  } catch (error) {
    if (isGone(error)) {
      return { entries: [], requests: 0, next };
    }
    throw error;
  }
};

/**
 * What the copy is, for whoever opens it later.
 *
 * @param _ctx - Service context; nothing is read.
 * @param copy - The copy.
 * @returns What it collected.
 */
const collectAbout: Collector = async (_ctx, copy) => ({
  entries: [
    {
      path: 'about.json',
      content: jsonFile({
        copy: copy.kind,
        company: { id: copy.company.id, name: copy.company.name },
        askedAt: copy.askedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        from: copy.context.baseUrl,
      }),
    },
  ],
  requests: 0,
  next: null,
});

/** What each stage collects. */
const COLLECTORS: Record<CompanyCopyStage, Collector> = {
  requests: collectRequests,
  projects: collectProjects,
  people: collectPeople,
  hours: collectHours,
  about: collectAbout,
};

/**
 * Collects one step of a copy. It only reads.
 *
 * @param ctx - Service context.
 * @param stage - What to collect.
 * @param copy - The copy.
 * @returns What it collected, and where the next step goes on.
 */
export default async function collect(
  ctx: ServiceContext,
  stage: CompanyCopyStage,
  copy: CopyToMake,
): Promise<Collected> {
  return COLLECTORS[stage](ctx, copy);
}
