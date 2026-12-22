/**
 * @file The projects stage of a copy of a company's data (decisions 0102 and
 * 0103): every project the company has access to that the copy's reader
 * sees, archived ones too, one after the other by key, each with its tasks a
 * few at a time. Nothing while projects are turned off. Everything is read
 * through the services the projects' pages use, as the copy's reader.
 */
import { csvCell, csvSeparator, type CsvValue, toCsv } from '@/lib/csv';
import translator from '@/lib/i18n/translator';

import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import {
  companyProjectKeys,
  getProject,
  listProjectLabels,
  listProjectMilestones,
} from '../projects';
import { getTask, listTaskNumbers, type TaskEntryView, type TaskView } from '../tasks';
import type { Collected, CopyToMake } from './collect';
import type { NewEntry } from './parts';
import { projectEntry, taskEntries } from './task-json';

/** How many tasks one step reads at most. */
export const TASKS_PER_STEP = 25;

/** After how long a step stops taking another task, in milliseconds. */
const STEP_MS = 10_000;

/** How many entries of a task's history are read at a time. */
const ENTRIES_PER_READ = 200;

/**
 * Whether an error says that something isn't there for the reader (any
 * more): it was deleted meanwhile, or projects were turned off.
 *
 * @param error - The error.
 * @returns Whether it's that.
 */
function isGone(error: unknown): boolean {
  return error instanceof ServiceError && error.code === 'not_found';
}

/**
 * Reads a task with its whole history.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @param reference - The task's reference, `ABC-1`.
 * @returns The task and its history, the oldest first; `null` when it's gone since it was listed.
 */
async function wholeTask(
  ctx: ServiceContext,
  copy: CopyToMake,
  reference: string,
): Promise<{ view: TaskView; entries: TaskEntryView[] } | null> {
  try {
    const view = await getTask(ctx, copy.reader, reference, {
      window: { offset: 0, limit: ENTRIES_PER_READ },
    });
    const entries = [...view.history.entries];
    while (entries.length < view.history.total) {
      // eslint-disable-next-line no-await-in-loop -- The next entries, once the ones before are read.
      const more = await getTask(ctx, copy.reader, reference, {
        window: { offset: entries.length, limit: ENTRIES_PER_READ },
      });
      if (more.history.entries.length === 0) {
        break;
      }
      entries.push(...more.history.entries);
    }
    // Oldest first, the order they happened in.
    return { view, entries };
  } catch (error) {
    if (isGone(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * A task's row in `tasks.csv`.
 *
 * @param copy - The copy.
 * @param view - The task.
 * @returns The cells.
 */
function taskRow(copy: CopyToMake, view: TaskView): CsvValue[] {
  const tTasks = translator(copy.locale, 'tasks');
  return [
    view.reference,
    view.project.name,
    view.title,
    tTasks('status.label', { status: view.status }),
    tTasks('priority.label', { priority: view.priority }),
    view.assignees.map((person) => person.name ?? copy.staffName).join(', '),
    view.milestone?.name ?? '',
    view.labels.map(({ name }) => name).join(', '),
    view.dueOn ?? '',
    view.createdAt.toISOString().slice(0, 16).replace('T', ' '),
    view.estimateMinutes ?? '',
    view.time.totalMinutes,
    view.files.length,
  ];
}

/**
 * The list's headings, in the language of whoever asked.
 *
 * @param copy - The copy.
 * @returns The cells.
 */
function headings(copy: CopyToMake): CsvValue[] {
  const t = translator(copy.locale, 'companies.data.file');
  return [
    t('number'),
    t('project'),
    t('title'),
    t('status'),
    t('priority'),
    t('assignedTo'),
    t('milestone'),
    t('labels'),
    t('dueOn'),
    t('createdAt'),
    t('estimate'),
    t('logged'),
    t('files'),
  ];
}

/**
 * The project's own file, the first time a step reaches it.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @param key - The project's key.
 * @returns Its entry.
 */
async function projectFile(ctx: ServiceContext, copy: CopyToMake, key: string): Promise<NewEntry> {
  const project = await getProject(ctx, copy.reader, key);
  const milestones = await listProjectMilestones(ctx, copy.reader, key);
  const labels = await listProjectLabels(ctx, copy.reader, key);
  return projectEntry(project, { milestones, labels }, copy.company.id);
}

/**
 * The next tasks of the project the copy is at, with the project's own file
 * first; then on to the next project, and once there's none, to the people.
 * The first step also writes the list's headings, once there's a project.
 *
 * @param ctx - Service context.
 * @param copy - The copy.
 * @returns What it collected.
 */
export default async function collectProjects(
  ctx: ServiceContext,
  copy: CopyToMake,
): Promise<Collected> {
  const done: Collected = {
    entries: [],
    requests: 0,
    tasks: 0,
    next: { stage: 'people', after: 0 },
  };
  const first = copy.projectKey === null;
  const [key] = first
    ? await companyProjectKeys(ctx, copy.reader, {
        companyId: copy.company.id,
        after: null,
        limit: 1,
      })
    : [copy.projectKey];
  if (key === undefined || key === null) {
    return done;
  }

  const until = Date.now() + STEP_MS;
  const entries: NewEntry[] = [];
  const rows: CsvValue[][] = [];
  let { after } = copy;
  let complete = false;
  try {
    if (after === 0) {
      entries.push(await projectFile(ctx, copy, key));
    }
    const numbers = await listTaskNumbers(ctx, copy.reader, key, {
      after,
      limit: TASKS_PER_STEP,
    });
    let read = 0;
    for (const number of numbers) {
      if (read > 0 && Date.now() >= until) {
        break;
      }
      // eslint-disable-next-line no-await-in-loop -- One task at a time: each makes many queries of its own.
      const found = await wholeTask(ctx, copy, `${key}-${number}`);
      if (found) {
        entries.push(...taskEntries(key, found.view, found.entries));
        rows.push(taskRow(copy, found.view));
      }
      after = number;
      read += 1;
    }
    complete = read === numbers.length && numbers.length < TASKS_PER_STEP;
  } catch (error) {
    // A project deleted or turned off since: on to the next one, with what it had.
    if (!isGone(error)) {
      throw error;
    }
    complete = true;
  }

  const separator = csvSeparator(copy.locale);
  const list = first
    ? toCsv([headings(copy), ...rows], separator)
    : // More of the same file: its rows alone, without another start.
      rows.map((row) => `${row.map(csvCell).join(separator)}\r\n`).join('');
  if (list !== '') {
    entries.push({ path: 'tasks.csv', content: list });
  }
  if (!complete) {
    return {
      entries,
      requests: 0,
      tasks: rows.length,
      next: { stage: 'projects', after, projectKey: key },
    };
  }
  const [nextKey] = await companyProjectKeys(ctx, copy.reader, {
    companyId: copy.company.id,
    after: key,
    limit: 1,
  });
  return {
    entries,
    requests: 0,
    tasks: rows.length,
    next: nextKey === undefined ? done.next : { stage: 'projects', after: 0, projectKey: nextKey },
  };
}
