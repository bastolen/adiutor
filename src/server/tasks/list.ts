/**
 * @file A project's tasks, as its Tasks table lists them (decision 0088):
 * narrowed by status (the open ones by default), priority, due date,
 * assignee (`./assignee-filter.ts`), milestone (`./milestone.ts`) and labels
 * (`./labels.ts`), sorted by the table's sort ending with the task's ID, a
 * page at a time, and searched by number, title and what's written (see
 * `./search.ts`).
 * Where a search found a task outside its number and title is told with an
 * excerpt, built as text, and each task comes with who it's assigned to, its
 * milestone and its labels. Everyone who reads the project reads its tasks.
 * My tasks (`./my-tasks.ts`) lists tasks across projects with the same
 * order, filters and search, from the pieces exported here.
 */
import {
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  lt,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';

import { task, taskEntry, user } from '@/db/schema';
import { todayIn } from '@/lib/calendar';
import {
  excerptAround,
  type ExcerptPart,
  LIST_EXCERPT_LENGTH,
  plainTextOf,
  searchWords,
} from '@/lib/search';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE, type TaskSort } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  dueWindow,
  formatTaskNumber,
  isTaskDueDay,
  isTaskDueFilter,
  isTaskPriority,
  isTaskStatus,
  isTaskStatusFilter,
  OPEN_TASK_STATUSES,
  statusesOfTaskFilter,
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
  taskNumberStartInSearch,
} from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { orderTerms, paginate } from '../pagination';
import { loadPictures } from '../people/pictures';
import { getProjectAccess } from '../projects';
import containsPattern, { searchQuery } from '../search';
import { assigneeCondition } from './assignee-filter';
import { type TaskPerson, taskPerson } from './detail';
import { labelsCondition, labelsOnTasks, type TaskLabelView } from './labels';
import { milestoneCondition, milestonesOfTasks, type TaskMilestoneView } from './milestone';
import { loadAssigneesOfTasks } from './participants';
import {
  taskCommentMatches,
  taskCommentsMatch,
  taskDescriptionMatches,
  taskTitleMatches,
} from './search';
import { parentJoin } from './subtasks';

/** A task as the Tasks table shows it. */
export interface TaskListItem {
  /** Its number with its project's key, e.g. `ABC-12`. */
  reference: string;
  /** Its title. */
  title: string;
  /** Its status. */
  status: TaskStatus;
  /** Its priority. */
  priority: TaskPriority;
  /** Its due date (`YYYY-MM-DD`), or `null`. */
  dueOn: string | null;
  /** Its parent's number with the project's key (e.g. `ABC-3`) when it's a subtask, else `null`. */
  parent: string | null;
  /** When it was created. */
  createdAt: Date;
  /** When it was last active: created, commented on or changed. */
  lastActivityAt: Date;
  /**
   * Who it's assigned to, by name: the people who still work on its
   * project, as its page shows them (IDs only for readers with
   * `users:view`).
   */
  assignees: TaskPerson[];
  /** The milestone of its project it's in, or `null` for none; every reader sees it. */
  milestone: TaskMilestoneView | null;
  /** Its project's labels on it, by name; every reader sees them. */
  labels: TaskLabelView[];
  /**
   * Where a search found it, when that's outside its number and title: its
   * description or a comment, with an excerpt. `null` without a search, and
   * when the number or the title matched.
   */
  found: TaskSearchFound | null;
}

/** Where a search found a task, outside its number and title. */
export interface TaskSearchFound {
  /** The text it was found in. */
  place: 'description' | 'comment';
  /** Who wrote the comment; `null` for the description. */
  author: TaskPerson | null;
  /** The text around the first word found, with the words found marked; built as text. */
  excerpt: ExcerptPart[];
}

/** What narrows a project's tasks down besides their status: the Tasks table's and the board's. */
export interface TaskFilters {
  /** The search, as typed; empty or left out for none. */
  search?: string;
  /** One priority, or nothing for every priority; anything else is every priority. */
  priority?: string | null;
  /** A due-date filter (`TASK_DUE_FILTERS`), or nothing for every task; anything else is none. */
  due?: string | null;
  /**
   * Who they're assigned to: `me`, `none`, or someone's key in the project
   * (`personKey`) whom a task of it is assigned to; anything else is
   * everyone (`./assignee-filter.ts`).
   */
  assignee?: string | null;
  /**
   * The ID of one of the project's milestones, open or closed, for its
   * tasks, or `none` (`NO_MILESTONE_FILTER`) for the tasks in none; anything
   * else is every task (`./milestone.ts`).
   */
  milestone?: string | null;
  /**
   * The keys of the project's labels a task must all have: at most
   * `MAX_LABEL_FILTER` count, and a key the project has no label with
   * narrows nothing, as a request's tag filter does (`./labels.ts`).
   */
  labels?: readonly string[] | null;
  /** The reader's time zone, for what "today" is to the due-date filters. */
  timeZone: string;
}

/** What {@link listTasks} is asked for, besides the table's state. */
export interface ListTasksOptions extends TaskFilters, Partial<TableState<TaskSort>> {
  /**
   * Which statuses: a status filter (`TASK_STATUS_FILTERS`, `open` by
   * default) or one status; anything else is the default.
   */
  status?: string | null;
}

/** A task's priority as a number, lowest first, to sort by. */
const PRIORITY_RANK = sql`case ${task.priority} ${sql.join(
  TASK_PRIORITIES.map((priority, rank) => sql`when ${priority} then ${rank}`),
  sql` `,
)} end`;

/**
 * The ORDER BY terms of a list of tasks: the Tasks table and My tasks.
 *
 * @param state - The table's state.
 * @returns The terms, ending with the task's ID.
 */
export function taskOrder(state: TableState<TaskSort>): SQL[] {
  switch (state.sort) {
    case 'created':
      return orderTerms(state.dir, task.createdAt, task.id);
    case 'priority':
      return orderTerms(state.dir, PRIORITY_RANK, task.id);
    case 'due':
      // A task without a due date comes last, whichever way.
      return [
        state.dir === 'asc'
          ? sql`${task.dueOn} asc nulls last`
          : sql`${task.dueOn} desc nulls last`,
        ...orderTerms(state.dir, task.id),
      ];
    default:
      return orderTerms(state.dir, task.lastActivityAt, task.id);
  }
}

/**
 * The statuses a status filter keeps: a filter (`TASK_STATUS_FILTERS`) or
 * one status, and anything else the default (the open tasks).
 *
 * @param value - The filter or status asked for.
 * @returns The statuses, or `null` for every status.
 */
export function statusesOf(value: string | null | undefined): readonly TaskStatus[] | null {
  if (isTaskStatusFilter(value)) {
    return statusesOfTaskFilter(value);
  }
  if (isTaskStatus(value)) {
    return [value];
  }
  return statusesOfTaskFilter(DEFAULT_TASK_STATUS_FILTER);
}

/**
 * The condition of a due-date filter.
 *
 * @param value - The filter asked for (`TASK_DUE_FILTERS`); anything else is none.
 * @param timeZone - The reader's time zone, for what "today" is.
 * @returns The condition, or nothing for every task.
 */
export function dueCondition(value: string | null | undefined, timeZone: string): SQL | undefined {
  if (!isTaskDueFilter(value)) {
    return undefined;
  }
  const local = todayIn(timeZone);
  const today = isTaskDueDay(local) ? local : todayIn('UTC');
  const window = dueWindow(value, today);
  if (window.kind === 'none') {
    return isNull(task.dueOn);
  }
  return and(
    inArray(task.status, [...OPEN_TASK_STATUSES]),
    window.from === null ? undefined : gte(task.dueOn, window.from),
    lt(task.dueOn, window.before),
  );
}

/**
 * The words a search looks for in what's written: none when the term is a
 * task's number with its key or "#" ("ABC-12"), which names a task rather
 * than words in one. Bare digits are looked for in the texts too.
 *
 * @param term - The search, trimmed.
 * @param key - The project's key.
 * @returns The words.
 */
function textSearchWords(term: string, key: string): string[] {
  return taskNumberStartInSearch(term, key) !== null && !/^\d+$/.test(term)
    ? []
    : searchWords(term);
}

/**
 * The conditions of a search in a task's texts: the title containing the
 * term, or, when it has words to look for, every word of it in one text:
 * the title, the description or a comment.
 *
 * @param term - The search, trimmed and not empty.
 * @param words - The words it looks for in what's written; none for a term that names a task.
 * @returns The conditions, any of which is a match.
 */
export function textConditions(term: string, words: readonly string[]): SQL[] {
  const inTexts: SQL[] = [ilike(task.title, containsPattern(term))];
  if (words.length > 0) {
    const query = searchQuery(term);
    inTexts.push(taskTitleMatches(query), taskDescriptionMatches(query), taskCommentsMatch(query));
  }
  return inTexts;
}

/**
 * The condition of a search: a number the task's number starts with (bare,
 * with "#" or with the project's key), the title containing the term, or
 * every word of it in one text: the title, the description or a comment.
 *
 * @param term - The search, trimmed and not empty.
 * @param key - The project's key.
 * @returns The condition.
 */
function matchesSearch(term: string, key: string): SQL | undefined {
  const inTexts = textConditions(term, textSearchWords(term, key));
  const digits = taskNumberStartInSearch(term, key);
  if (digits === null) {
    return or(...inTexts);
  }
  // Only digits, so nothing in it means anything to LIKE.
  return or(like(sql`${task.number}::text`, `${digits}%`), ...inTexts);
}

/**
 * The condition of a project's tasks narrowed down as its Tasks table and
 * its board narrow them: the search, the priority, the due date, the
 * assignee, the milestone and the labels. The status is each one's own: the
 * table's status links, the board's lanes.
 *
 * @param ctx - Service context.
 * @param actor - The reader, whom the Assignee filter's `me` stands for.
 * @param project - The project.
 * @param project.id - Its ID.
 * @param project.key - Its key, which a search for a task's number may name.
 * @param filters - What narrows the tasks down.
 * @returns The condition.
 */
export async function taskListCondition(
  ctx: ServiceContext,
  actor: Actor,
  project: { id: string; key: string },
  filters: TaskFilters,
): Promise<SQL | undefined> {
  const term = filters.search?.trim() ?? '';
  return and(
    eq(task.projectId, project.id),
    isTaskPriority(filters.priority) ? eq(task.priority, filters.priority) : undefined,
    dueCondition(filters.due, filters.timeZone),
    await assigneeCondition(ctx.db, actor, project.id, filters.assignee),
    await milestoneCondition(ctx.db, project.id, filters.milestone),
    await labelsCondition(ctx.db, project.id, filters.labels),
    term ? matchesSearch(term, project.key) : undefined,
  );
}

/** A task as a list selects it: the Tasks table, the board. */
export interface TaskListRow extends Omit<
  TaskListItem,
  'reference' | 'found' | 'assignees' | 'parent' | 'milestone' | 'labels'
> {
  /** Its ID. */
  id: string;
  /** Its number in the project. */
  number: number;
  /** Its parent's number in the project, when it's a subtask. */
  parentNumber: number | null;
  /** The milestone its row names, or `null`. */
  milestoneId: string | null;
}

/**
 * Starts the query of a list's tasks as {@link TaskListRow}s, each with its
 * parent's number when it's a subtask (`parentJoin`); the list adds which
 * tasks and their order.
 *
 * @param ctx - Service context.
 * @returns The query.
 */
export function selectTaskListRows(ctx: ServiceContext) {
  const { parent, on } = parentJoin();
  return ctx.db
    .select({
      id: task.id,
      number: task.number,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueOn: task.dueOn,
      parentNumber: parent.number,
      milestoneId: task.milestoneId,
      createdAt: task.createdAt,
      lastActivityAt: task.lastActivityAt,
    })
    .from(task)
    .leftJoin(parent, on);
}

/** A task of a page a search found, as {@link whereFound} reads it. */
export interface FoundTask {
  /** Its ID. */
  id: string;
  /** Its title. */
  title: string;
  /** Whether the search named it by its number. */
  numberMatched: boolean;
}

/**
 * Finds where a search found each task of a page that its number and title
 * don't explain: its description, else its latest comment with every word.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param rows - The page's tasks.
 * @param term - The search, trimmed.
 * @param words - The words it looks for in what's written; none for a term that names a task.
 * @returns Where each was found, by task ID; tasks without one are left out.
 */
export async function whereFound(
  ctx: ServiceContext,
  actor: Actor,
  rows: readonly FoundTask[],
  term: string,
  words: readonly string[],
): Promise<Map<string, TaskSearchFound>> {
  const found = new Map<string, TaskSearchFound>();
  const candidates = rows
    .filter(
      ({ numberMatched, title }) =>
        !numberMatched && !title.toLowerCase().includes(term.toLowerCase()),
    )
    .map(({ id }) => id);
  if (candidates.length === 0 || words.length === 0) {
    return found;
  }
  const query = searchQuery(term);
  const inTitle = new Set(
    (
      await ctx.db
        .select({ id: task.id })
        .from(task)
        .where(and(inArray(task.id, candidates), taskTitleMatches(query)))
    ).map(({ id }) => id),
  );
  const ids = candidates.filter((id) => !inTitle.has(id));
  if (ids.length === 0) {
    return found;
  }
  const [descriptions, comments] = await Promise.all([
    ctx.db
      .select({ id: task.id, description: task.description })
      .from(task)
      .where(and(inArray(task.id, ids), taskDescriptionMatches(query))),
    ctx.db
      .selectDistinctOn([taskEntry.taskId], {
        taskId: taskEntry.taskId,
        body: taskEntry.body,
        authorId: user.id,
        authorName: user.name,
        authorRole: user.platformRole,
      })
      .from(taskEntry)
      .leftJoin(user, eq(taskEntry.authorId, user.id))
      .where(and(inArray(taskEntry.taskId, ids), taskCommentMatches(query)))
      .orderBy(taskEntry.taskId, desc(taskEntry.id)),
  ]);
  /**
   * The excerpt of a stored text around the first word found.
   *
   * @param text - The stored Markdown.
   * @returns The excerpt's parts.
   */
  const excerptOf = (text: string) => excerptAround(plainTextOf(text), words, LIST_EXCERPT_LENGTH);
  const pictures = await loadPictures(
    ctx.db,
    comments.map(({ authorId }) => authorId),
  );
  comments.forEach(({ taskId, body, authorId, authorName, authorRole }) => {
    if (body !== null) {
      found.set(taskId, {
        place: 'comment',
        author: taskPerson(
          { id: authorId, name: authorName, platformRole: authorRole },
          actor,
          pictures,
        ),
        excerpt: excerptOf(body),
      });
    }
  });
  // The description comes first: it's what the task is about.
  descriptions.forEach(({ id, description }) => {
    found.set(id, { place: 'description', author: null, excerpt: excerptOf(description) });
  });
  return found;
}

/**
 * Turns the tasks a list selected into what it shows: each with its
 * reference, its parent's when it's a subtask, who it's assigned to (by name, as `taskPerson` shows them to
 * the reader), its milestone and labels and, with a search, where the search
 * found it. A few queries for the whole list, whatever its size.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param project - The tasks' project.
 * @param project.id - Its ID.
 * @param project.key - Its key, which the references start with.
 * @param rows - The tasks, as selected.
 * @param term - The search, trimmed; empty for none.
 * @returns Each task as the list shows it, by its ID.
 */
export async function loadTaskListItems(
  ctx: ServiceContext,
  actor: Actor,
  project: { id: string; key: string },
  rows: readonly TaskListRow[],
  term: string,
): Promise<Map<string, TaskListItem>> {
  const digits = taskNumberStartInSearch(term, project.key);
  const found = term
    ? await whereFound(
        ctx,
        actor,
        rows.map(({ id, number, title }) => ({
          id,
          title,
          numberMatched: digits !== null && String(number).startsWith(digits),
        })),
        term,
        textSearchWords(term, project.key),
      )
    : new Map<string, TaskSearchFound>();
  const inProject = rows.map(({ id, milestoneId }) => ({
    id,
    projectId: project.id,
    milestoneId,
  }));
  const [assignees, milestones, labels] = await Promise.all([
    loadAssigneesOfTasks(
      ctx.db,
      project.id,
      rows.map(({ id }) => id),
    ),
    milestonesOfTasks(ctx.db, inProject),
    labelsOnTasks(ctx.db, inProject),
  ]);
  const pictures = await loadPictures(
    ctx.db,
    [...assignees.values()].flatMap((people) => people.map(({ id }) => id)),
  );
  return new Map(
    rows.map(({ id, number, parentNumber, milestoneId, ...row }) => [
      id,
      {
        ...row,
        reference: formatTaskNumber(project.key, number),
        parent: parentNumber === null ? null : formatTaskNumber(project.key, parentNumber),
        assignees: (assignees.get(id) ?? []).map((person) => taskPerson(person, actor, pictures)),
        milestone: milestones.get(id) ?? null,
        labels: labels.get(id) ?? [],
        found: found.get(id) ?? null,
      },
    ]),
  );
}

/**
 * Lists a project's tasks for its Tasks table, each with the people it's
 * assigned to, its milestone and its labels, narrowed down by
 * {@link taskListCondition} and the status.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param projectKey - The project's key, as its address names it.
 * @param options - The table's state, the filters, the search and the reader's time zone.
 * @returns A page of tasks.
 * @throws {ServiceError} `not_found` if the project doesn't exist, the reader can't see it or
 *   projects are off.
 */
export async function listTasks(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
  options: ListTasksOptions,
): Promise<Paged<TaskListItem>> {
  const { project } = await getProjectAccess(ctx.db, actor, projectKey);
  const {
    search = '',
    status,
    priority,
    due,
    assignee,
    milestone,
    labels,
    timeZone,
    ...table
  } = options;
  const state = resolveTableState(PROJECT_TASKS_TABLE, table);
  const term = search.trim();
  const statuses = statusesOf(status);
  const where = and(
    await taskListCondition(ctx, actor, project, {
      search: term,
      priority,
      due,
      assignee,
      milestone,
      labels,
      timeZone,
    }),
    statuses === null ? undefined : inArray(task.status, [...statuses]),
  );
  return paginate(
    state,
    () => ctx.db.$count(task, where),
    async (limit, offset) => {
      const rows: TaskListRow[] = await selectTaskListRows(ctx)
        .where(where)
        .orderBy(...taskOrder(state))
        .limit(limit)
        .offset(offset);
      const items = await loadTaskListItems(ctx, actor, project, rows, term);
      return rows.flatMap(({ id }) => items.get(id) ?? []);
    },
  );
}
