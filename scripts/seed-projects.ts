/**
 * @file Sample projects for local development and the documentation's
 * pictures, used by `scripts/seed-dev.ts` after the sample requests (decision
 * 0088, `docs/projects.md`): five projects (a website relaunch with
 * milestones, labels and fourteen tasks, a mobile app, a staff-only intranet,
 * an archived one and an archived one whose deletion is planned, due in 10
 * days, beside the key of one that was deleted), with the people on their tasks, subtasks, a checklist,
 * links between tasks, requests linked to tasks, comments with a mention,
 * logged time with a correction and estimates. Turns `projects.enabled` on.
 * Each row is stored as its service would have stored it, with the history
 * entries it leaves, and the changes of a project are played in the order they
 * happened, so every task's history is in order and its last activity is its
 * latest entry that isn't logged time. All dates are relative to the moment
 * the seed runs; the people and companies are the seed's own. The data is in
 * `scripts/sample-projects.ts`.
 */
/* eslint-disable jsdoc/require-jsdoc -- The callbacks that store a happening are described by the `Happening` type they're given to. */
import { and, eq, inArray } from 'drizzle-orm';

import type { DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { defined, firstRow } from '../src/lib/defined';
import { DELETION_WAIT_DAYS } from '../src/lib/deletion';
import { labelKeyFromName } from '../src/lib/projects';
import { storedMentionMarker } from '../src/lib/requests';
import { otherSideOfLink, type TaskLinkKind } from '../src/lib/tasks';
import { writeSettings } from '../src/server/settings';
import {
  SAMPLE_CHECKLIST,
  SAMPLE_COMMENTS,
  SAMPLE_LINKS,
  SAMPLE_PROJECTS,
  SAMPLE_RETIRED_PROJECT_KEYS,
  SAMPLE_SUBSCRIBERS,
  SAMPLE_TASK_TIME,
  type SampleProject,
  type SampleTask,
  type Who,
} from './sample-projects';
import { seedAddress, type SeedNames } from './seed-names';

/** A minute in milliseconds. */
const MINUTE = 60 * 1000;

/** A day in milliseconds. */
const DAY = 24 * 60 * MINUTE;

/** The seeded people the projects are about. */
export interface ProjectPeople {
  /** Alex Admin, a staff Admin. */
  admin: string;
  /** Morgan Manager. */
  manager: string;
  /** Sam Support. */
  support: string;
  /** Avery Alpha, Alpha's Admin. */
  alphaAdmin: string;
  /** Casey Client, a Client in Alpha. */
  alphaClient: string;
}

/** The seeded companies the projects are about. */
export interface ProjectCompanies {
  /** The first company (Alpha). */
  alpha: string;
  /** The second company (Beta). */
  beta: string;
}

/** One thing that happens in a project, played in the order of its time. */
interface Happening {
  /** When it happens, in milliseconds. */
  at: number;
  /** Stores it. */
  run: () => Promise<void>;
}

/** What storing one project needs. */
interface Context {
  /** The seed's transaction. */
  tx: DatabaseTransaction;
  /** The moment the seed started, which every date is relative to. */
  now: number;
  /** The people, by their place in the sample data. */
  who: Record<Who, string>;
  /** The IDs of the tasks stored so far, by `KEY-number`. */
  tasks: Map<string, string>;
  /** When each task last had an entry (milliseconds), by ID. */
  activity: Map<string, number>;
}

/**
 * A time before now.
 *
 * @param context - The seed's context.
 * @param days - How many days before.
 * @param minutes - Minutes to add after that, to keep the order within a day.
 * @returns The time, in milliseconds.
 */
function ago(context: Context, days: number, minutes = 0): number {
  return context.now - days * DAY + minutes * MINUTE;
}

/**
 * A day as a date: today, or some days from it.
 *
 * @param context - The seed's context.
 * @param days - How many days from today (negative: before).
 * @returns The date as `YYYY-MM-DD`.
 */
function dayOf(context: Context, days: number): string {
  return new Date(context.now + days * DAY).toISOString().slice(0, 10);
}

/**
 * Notes that something happened to a task at a time, which moves its last
 * activity there when that's later than what it has.
 *
 * @param context - The seed's context.
 * @param taskId - The task.
 * @param at - When, in milliseconds.
 */
function touch(context: Context, taskId: string, at: number): void {
  context.activity.set(taskId, Math.max(context.activity.get(taskId) ?? 0, at));
}

/**
 * Stores an entry in a task's history and moves its last activity, as the
 * services do: logged time is the one kind of entry that leaves it where it is.
 *
 * @param context - The seed's context.
 * @param taskId - The task.
 * @param at - When it happened, in milliseconds.
 * @param values - The rest of the entry: its kind, author and values.
 * @returns The entry's ID.
 */
async function storeEntry(
  context: Context,
  taskId: string,
  at: number,
  values: Omit<typeof schema.taskEntry.$inferInsert, 'taskId' | 'createdAt'>,
): Promise<string> {
  const stored = firstRow(
    await context.tx
      .insert(schema.taskEntry)
      .values({ ...values, taskId, createdAt: new Date(at) })
      .returning({ id: schema.taskEntry.id }),
    'the task entry',
  );
  if (values.kind !== 'time') {
    touch(context, taskId, at);
  }
  return stored.id;
}

/**
 * Subscribes people to a task, as `subscribeAutomatically` does.
 *
 * @param context - The seed's context.
 * @param taskId - The task.
 * @param people - Who.
 * @param at - When, in milliseconds.
 */
async function subscribe(
  context: Context,
  taskId: string,
  people: readonly string[],
  at: number,
): Promise<void> {
  await context.tx
    .insert(schema.taskParticipant)
    .values(
      [...new Set(people)].map((userId) => ({
        taskId,
        userId,
        role: 'subscriber' as const,
        createdAt: new Date(at),
      })),
    )
    .onConflictDoNothing();
}

/**
 * The ID of a task stored earlier.
 *
 * @param context - The seed's context.
 * @param key - The project's key.
 * @param number - The task's number.
 * @returns Its ID.
 */
function taskIdOf(context: Context, key: string, number: number): string {
  return defined(context.tasks.get(`${key}-${number}`), `the task ${key}-${number}`);
}

/** What a project's tasks need to know about its rows. */
interface Rows {
  /** The project's ID. */
  projectId: string;
  /** Milestone IDs by name. */
  milestones: Map<string, string>;
  /** Label IDs by name. */
  labels: Map<string, string>;
  /** The sample requests tasks are linked to, by title. */
  requests: Map<string, string>;
}

/**
 * Stores a project's own rows: the project, its staff members, its
 * companies, and its milestones and labels.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @param companies - The seeded companies.
 * @returns The IDs the tasks need.
 */
async function storeProject(
  context: Context,
  project: SampleProject,
  companies: ProjectCompanies,
): Promise<Pick<Rows, 'projectId' | 'milestones' | 'labels'>> {
  const { tx, who } = context;
  const lead = who[project.lead];
  const created = new Date(ago(context, project.created));
  const stored = firstRow(
    await tx
      .insert(schema.project)
      .values({
        key: project.key,
        name: project.name,
        description: project.description,
        leadId: lead,
        createdBy: lead,
        createdAt: created,
        lastNumber: project.tasks.length,
        archivedAt: project.archived ? new Date(ago(context, project.archived.days)) : null,
        archivedBy: project.archived ? who[project.archived.by] : null,
      })
      .returning({ id: schema.project.id }),
    'the sample project',
  );
  if (project.deletion) {
    const dueAt = ago(context, -project.deletion.dueInDays);
    await tx.insert(schema.plannedDeletion).values({
      projectId: stored.id,
      dueAt: new Date(dueAt),
      plannedBy: who[project.deletion.by],
      createdAt: new Date(dueAt - DELETION_WAIT_DAYS * DAY),
    });
  }
  const staff = project.staff.map((name) => who[name]);
  if (staff.length > 0) {
    await tx.insert(schema.projectMember).values(
      staff.map((userId) => ({
        projectId: stored.id,
        userId,
        addedBy: lead,
        createdAt: created,
      })),
    );
  }
  if (project.companies.length > 0) {
    await tx.insert(schema.projectCompany).values(
      project.companies.map(({ company, level }) => ({
        projectId: stored.id,
        companyId: companies[company],
        level,
        addedBy: lead,
        createdAt: created,
      })),
    );
  }
  const milestones = new Map<string, string>();
  for (const milestone of project.milestones) {
    const row = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One transaction: each row after the other.
      await tx
        .insert(schema.projectMilestone)
        .values({
          projectId: stored.id,
          name: milestone.name,
          description: milestone.description,
          dueOn: dayOf(context, milestone.due),
          closedAt:
            milestone.closed === undefined ? null : new Date(ago(context, milestone.closed)),
          createdBy: lead,
          createdAt: created,
        })
        .returning({ id: schema.projectMilestone.id }),
      'the sample milestone',
    );
    milestones.set(milestone.name, row.id);
  }
  const labels = new Map<string, string>();
  const keys = new Set<string>();
  for (const label of project.labels) {
    const key = labelKeyFromName(label.name, (taken) => keys.has(taken));
    keys.add(key);

    const row = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One transaction: each row after the other.
      await tx
        .insert(schema.projectLabel)
        .values({
          projectId: stored.id,
          key,
          name: label.name,
          tone: label.tone,
          createdBy: lead,
          createdAt: created,
        })
        .returning({ id: schema.projectLabel.id }),
      'the sample label',
    );
    labels.set(label.name, row.id);
  }
  return { projectId: stored.id, milestones, labels };
}

/**
 * The statuses a task went through on its way to where it stands, each with
 * how many days ago it got there.
 *
 * @param task - The sample task.
 * @returns The changes, oldest first.
 */
function statusPath(task: SampleTask): { to: string; days: number }[] {
  const path: { to: string; days: number }[] = [];
  if (task.started !== undefined) {
    path.push({ to: 'in_progress', days: task.started });
  }
  if (task.reviewed !== undefined) {
    path.push({ to: 'in_review', days: task.reviewed });
  }
  if (task.finished !== undefined) {
    path.push({ to: task.status, days: task.finished });
  }
  return path;
}

/**
 * Plays what happens when a task is created and set up: its row, who follows
 * it, the entries for its parent, assignees, priority, due date, estimate,
 * milestone and labels, and the changes of its status.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @param rows - The project's rows.
 * @param task - The sample task.
 * @param number - Its number.
 * @returns What happens, in order.
 */
function happeningsOfTask(
  context: Context,
  project: SampleProject,
  rows: Rows,
  task: SampleTask,
  number: number,
): Happening[] {
  const { tx, who } = context;
  const key = `${project.key}-${number}`;
  const author = who[task.by];
  const lead = who[project.lead];
  const at = ago(context, task.created);
  let step = 0;
  /**
   * The next minute after the task was created, so its set-up entries keep their order.
   *
   * @returns The time, in milliseconds.
   */
  const next = () => {
    step += 1;
    return at + step * MINUTE;
  };
  const happenings: Happening[] = [];
  const add = (when: number, run: () => Promise<void>) => happenings.push({ at: when, run });

  add(at, async () => {
    const parentId = task.parent === undefined ? null : taskIdOf(context, project.key, task.parent);
    const created = firstRow(
      await tx
        .insert(schema.task)
        .values({
          projectId: rows.projectId,
          number,
          parentId,
          milestoneId: task.milestone ? (rows.milestones.get(task.milestone) ?? null) : null,
          title: task.title,
          description: task.description ?? '',
          status: task.status,
          priority: task.priority ?? 'normal',
          dueOn: task.due === undefined ? null : dayOf(context, task.due),
          estimateMinutes: task.estimate ?? null,
          createdBy: author,
          createdAt: new Date(at),
          lastActivityAt: new Date(at),
        })
        .returning({ id: schema.task.id }),
      'the sample task',
    );
    context.tasks.set(key, created.id);
    touch(context, created.id, at);
    // The creator and, while they work on it, the lead follow every new task.
    await subscribe(context, created.id, [author, lead], at);
    if (parentId !== null) {
      await storeEntry(context, parentId, at, {
        kind: 'subtasks',
        authorId: author,
        otherTaskId: created.id,
        toValue: 'added',
      });
    }
  });

  for (const name of task.assignees ?? []) {
    const when = next();
    add(when, async () => {
      const taskId = taskIdOf(context, project.key, number);
      await tx
        .insert(schema.taskParticipant)
        .values({ taskId, userId: who[name], role: 'assignee', createdAt: new Date(when) });
      await subscribe(context, taskId, [who[name]], when);
      await storeEntry(context, taskId, when, {
        kind: 'assignees',
        authorId: author,
        personId: who[name],
        toValue: 'assigned',
      });
    });
  }
  if (task.priority && task.priority !== 'normal') {
    const when = next();
    add(when, async () => {
      await storeEntry(context, taskIdOf(context, project.key, number), when, {
        kind: 'priority',
        authorId: author,
        fromValue: 'normal',
        toValue: task.priority,
      });
    });
  }
  if (task.due !== undefined) {
    const when = next();
    add(when, async () => {
      await storeEntry(context, taskIdOf(context, project.key, number), when, {
        kind: 'due',
        authorId: author,
        toValue: dayOf(context, defined(task.due, 'the due date')),
      });
    });
  }
  if (task.estimate !== undefined) {
    const when = next();
    add(when, async () => {
      await storeEntry(context, taskIdOf(context, project.key, number), when, {
        kind: 'estimate',
        authorId: author,
        toValue: String(task.estimate),
      });
    });
  }
  if (task.milestone) {
    const when = next();
    add(when, async () => {
      await storeEntry(context, taskIdOf(context, project.key, number), when, {
        kind: 'milestone',
        authorId: author,
        milestoneId: rows.milestones.get(defined(task.milestone, 'the milestone')),
      });
    });
  }
  for (const name of task.labels ?? []) {
    const when = next();
    add(when, async () => {
      const taskId = taskIdOf(context, project.key, number);
      const labelId = defined(rows.labels.get(name), `the label ${name}`);
      await tx.insert(schema.taskLabel).values({ taskId, labelId, addedAt: new Date(when) });
      await storeEntry(context, taskId, when, {
        kind: 'labels',
        authorId: author,
        labelId,
        toValue: 'added',
      });
    });
  }
  let from = 'todo';
  for (const { to, days } of statusPath(task)) {
    const was = from;
    from = to;
    add(ago(context, days), async () => {
      await storeEntry(context, taskIdOf(context, project.key, number), ago(context, days), {
        kind: 'status',
        authorId: author,
        fromValue: was,
        toValue: to,
      });
    });
  }
  return happenings;
}

/**
 * Plays the comments, with a mention stored as `storeTaskMentions` does: a
 * row for the mention, and a marker in the text that points at it.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @returns What happens, in order.
 */
function happeningsOfComments(context: Context, project: SampleProject): Happening[] {
  const { tx, who } = context;
  return SAMPLE_COMMENTS.filter(({ project: key }) => key === project.key).map((comment) => {
    const at = ago(context, comment.days);
    return {
      at,
      run: async () => {
        const taskId = taskIdOf(context, project.key, comment.task);
        const entryId = await storeEntry(context, taskId, at, {
          kind: 'comment',
          authorId: who[comment.by],
          body: comment.text,
        });
        await subscribe(context, taskId, [who[comment.by]], at);
        let body = comment.text;
        for (const match of comment.text.matchAll(/\{@(\w+)\}/g)) {
          const name = defined(match[1], 'the mentioned person');
          const mentioned = who[name as Who];

          const row = firstRow(
            // eslint-disable-next-line no-await-in-loop -- One transaction: each row after the other.
            await tx
              .insert(schema.taskMention)
              .values({ taskId, entryId, userId: mentioned, createdAt: new Date(at) })
              .returning({ id: schema.taskMention.id }),
            'the mention',
          );
          body = body.replaceAll(`{@${name}}`, storedMentionMarker(row.id));
          // eslint-disable-next-line no-await-in-loop -- One transaction: each row after the other.
          await subscribe(context, taskId, [mentioned], at);
        }
        await tx.update(schema.taskEntry).set({ body }).where(eq(schema.taskEntry.id, entryId));
      },
    };
  });
}

/**
 * Plays the time logged on tasks: each logging, and the correction of one,
 * with its entry and its version as `logTaskTime` and `changeTaskTime` store them.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @returns What happens, in order.
 */
function happeningsOfTime(context: Context, project: SampleProject): Happening[] {
  const { tx, who } = context;
  return SAMPLE_TASK_TIME.filter(({ project: key }) => key === project.key).flatMap((time) => {
    const loggedAt = ago(context, time.days);
    const workedOn = dayOf(context, -time.days);
    const first = time.correctedFrom?.minutes ?? time.minutes;
    const userId = who[time.by];
    let timeId = '';
    const happenings: Happening[] = [
      {
        at: loggedAt,
        run: async () => {
          const taskId = taskIdOf(context, project.key, time.task);
          timeId = firstRow(
            await tx
              .insert(schema.taskTime)
              .values({
                taskId,
                userId,
                workedOn,
                minutes: first,
                description: time.description,
                createdAt: new Date(loggedAt),
              })
              .returning({ id: schema.taskTime.id }),
            'the logged time',
          ).id;
          const entryId = await storeEntry(context, taskId, loggedAt, {
            kind: 'time',
            authorId: userId,
            toValue: 'logged',
          });
          await tx.insert(schema.taskTimeVersion).values({
            timeId,
            entryId,
            version: 1,
            userId,
            workedOn,
            minutes: first,
            description: time.description,
            createdAt: new Date(loggedAt),
          });
        },
      },
    ];
    if (time.correctedFrom) {
      const correctedAt = ago(context, time.correctedFrom.days);
      happenings.push({
        at: correctedAt,
        run: async () => {
          const taskId = taskIdOf(context, project.key, time.task);
          await tx
            .update(schema.taskTime)
            .set({ minutes: time.minutes, version: 2 })
            .where(eq(schema.taskTime.id, timeId));
          const entryId = await storeEntry(context, taskId, correctedAt, {
            kind: 'time',
            authorId: userId,
            toValue: 'changed',
          });
          await tx.insert(schema.taskTimeVersion).values({
            timeId,
            entryId,
            version: 2,
            userId,
            workedOn,
            minutes: time.minutes,
            description: time.description,
            createdAt: new Date(correctedAt),
          });
        },
      });
    }
    return happenings;
  });
}

/**
 * Plays what the showcase task (WEB-5) has besides: its checklist, the people
 * who follow it, and the links between tasks of the project.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @returns What happens, in order.
 */
function happeningsOfShowcase(context: Context, project: SampleProject): Happening[] {
  const { tx, who } = context;
  const happenings: Happening[] = [];
  if (project.key !== 'WEB') {
    return happenings;
  }
  const { manager } = who;
  happenings.push({
    at: ago(context, 27),
    run: async () => {
      const taskId = taskIdOf(context, 'WEB', 5);
      await tx.insert(schema.taskChecklistItem).values(
        SAMPLE_CHECKLIST.map((item, index) => ({
          taskId,
          position: index + 1,
          text: item.text,
          checkedAt: item.ticked ? new Date(ago(context, item.ticked.days)) : null,
          checkedBy: item.ticked ? who[item.ticked.by] : null,
          createdBy: manager,
          createdAt: new Date(ago(context, 27)),
        })),
      );
    },
  });
  happenings.push({
    at: ago(context, 20),
    run: async () => {
      await subscribe(
        context,
        taskIdOf(context, 'WEB', 5),
        SAMPLE_SUBSCRIBERS.map((name) => who[name]),
        ago(context, 20),
      );
    },
  });
  for (const link of SAMPLE_LINKS) {
    const at = ago(context, link.days);
    happenings.push({
      at,
      run: async () => {
        const oneId = taskIdOf(context, project.key, link.task);
        const otherId = taskIdOf(context, project.key, link.other);
        const kind: TaskLinkKind = link.kind;
        await tx.insert(schema.taskLink).values(
          oneId < otherId
            ? { taskId: oneId, otherTaskId: otherId, kind, createdAt: new Date(at) }
            : {
                taskId: otherId,
                otherTaskId: oneId,
                kind: otherSideOfLink(kind),
                createdAt: new Date(at),
              },
        );
        await storeEntry(context, oneId, at, {
          kind: 'link',
          authorId: manager,
          otherTaskId: otherId,
          linkKind: kind,
          toValue: 'added',
        });
        await storeEntry(context, otherId, at, {
          kind: 'link',
          authorId: manager,
          otherTaskId: oneId,
          linkKind: otherSideOfLink(kind),
          toValue: 'added',
        });
      },
    });
  }
  return happenings;
}

/**
 * Plays the links between a project's tasks and the sample requests they're
 * made from or about (decision 0090), which leave no history entry.
 *
 * @param context - The seed's context.
 * @param project - The sample project.
 * @param rows - The project's rows.
 * @returns What happens, in order.
 */
function happeningsOfRequests(context: Context, project: SampleProject, rows: Rows): Happening[] {
  return project.tasks.flatMap((task, index) => {
    if (!task.request) {
      return [];
    }
    const requestId = defined(rows.requests.get(task.request), `the request ${task.request}`);
    // Made from the request: linked as it's created; linked later otherwise.
    const at = task.created <= 5 ? ago(context, task.created, 5) : ago(context, 2);
    return [
      {
        at,
        run: async () => {
          await context.tx.insert(schema.taskRequestLink).values({
            taskId: taskIdOf(context, project.key, index + 1),
            requestId,
            createdBy: context.who[task.by],
            createdAt: new Date(at),
          });
        },
      },
    ];
  });
}

/**
 * Finds the sample requests that tasks are linked to.
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies the projects are about, whose requests they are.
 * @returns Their IDs by title.
 */
async function linkedRequests(
  tx: DatabaseTransaction,
  companies: ProjectCompanies,
): Promise<Map<string, string>> {
  const titles = [
    ...new Set(
      SAMPLE_PROJECTS.flatMap(({ tasks }) => tasks.flatMap(({ request }) => request ?? [])),
    ),
  ];
  const found = await tx
    .select({ id: schema.request.id, title: schema.request.title })
    .from(schema.request)
    .where(
      and(
        inArray(schema.request.companyId, [companies.alpha, companies.beta]),
        inArray(schema.request.title, titles),
      ),
    );
  return new Map(found.map(({ id, title }) => [title, id]));
}

/**
 * Seeds the sample projects and turns projects on. Runs after the sample
 * requests, which some tasks are linked to.
 *
 * @param tx - The seed's transaction.
 * @param people - The seeded people.
 * @param companies - The seeded companies.
 * @param names - The names of the seeded data, to find the two people not in `people`.
 */
export default async function seedProjects(
  tx: DatabaseTransaction,
  people: ProjectPeople,
  companies: ProjectCompanies,
  names: SeedNames,
): Promise<void> {
  await writeSettings(tx, { 'projects.enabled': true });
  const extra = await tx
    .select({ id: schema.user.id, email: schema.user.email })
    .from(schema.user)
    .where(
      inArray(schema.user.email, [
        seedAddress(names, 'finance'),
        seedAddress(names, 'alpha.watcher'),
      ]),
    );
  const idOf = (local: string) =>
    defined(
      extra.find(({ email }) => email === seedAddress(names, local))?.id,
      `the seeded account ${local}`,
    );
  const context: Context = {
    tx,
    now: Date.now(),
    who: {
      admin: people.admin,
      manager: people.manager,
      support: people.support,
      finance: idOf('finance'),
      avery: people.alphaAdmin,
      casey: people.alphaClient,
      wren: idOf('alpha.watcher'),
    },
    tasks: new Map(),
    activity: new Map(),
  };
  const requests = await linkedRequests(tx, companies);
  for (const project of SAMPLE_PROJECTS) {
    // eslint-disable-next-line no-await-in-loop -- One transaction: each project after the other.
    const stored = await storeProject(context, project, companies);
    const rows: Rows = { ...stored, requests };
    const happenings = [
      ...project.tasks.flatMap((task, index) =>
        happeningsOfTask(context, project, rows, task, index + 1),
      ),
      ...happeningsOfComments(context, project),
      ...happeningsOfTime(context, project),
      ...happeningsOfShowcase(context, project),
      ...happeningsOfRequests(context, project, rows),
    ].sort((a, b) => a.at - b.at);
    for (const happening of happenings) {
      // eslint-disable-next-line no-await-in-loop -- One transaction: each change after the other, in the order it happened.
      await happening.run();
    }
  }
  await tx
    .insert(schema.retiredProjectKey)
    .values(SAMPLE_RETIRED_PROJECT_KEYS.map((key) => ({ key })));
  for (const [taskId, at] of context.activity) {
    // eslint-disable-next-line no-await-in-loop -- One transaction: each row after the other.
    await tx
      .update(schema.task)
      .set({ lastActivityAt: new Date(at) })
      .where(eq(schema.task.id, taskId));
  }
}
