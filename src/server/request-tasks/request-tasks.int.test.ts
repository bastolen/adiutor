/**
 * @file Integration tests for requests linked to tasks (decision 0090):
 * linking and unlinking from either page by whoever works on both, the
 * refusals and limits, also when two links to one request come at the same
 * moment; what a task's page and a request's page show of the links to
 * readers of one side or both; and turning a request into a task, which
 * links them and leaves the request as it was.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import {
  project as projectTable,
  request,
  requestEntry,
  requestMention,
  task,
  taskEntry,
  taskRequestLink,
  user,
} from '@/db/schema';
import { MAX_REQUESTS_PER_TASK, MAX_TASKS_PER_REQUEST } from '@/lib/input-rules';
import {
  formatRequestNumber,
  MENTION_KEY_LENGTH,
  storedMentionMarker,
  writtenMentionMarker,
} from '@/lib/requests';

import {
  createTaskFromRequest,
  linkRequestToTask,
  linkTaskToRequest,
  requestForNewTask,
  requestsOfTask,
  tasksOfRequestPage,
  unlinkRequestAndTask,
} from '.';
import {
  atTheSameMoment,
  companyPersonOf,
  createCompany,
  deactivateCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  signedInAs,
  staffActor,
  staffMemberOf,
  storeProject,
  storeRequest,
  storeTask,
  turnOnProjects,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import type { ProjectRow } from '../projects';
import { lockRequestToLink, requestToLink } from '../requests';

const { ctx, db } = setupTestContext();

/** A project, its people, and requests of every kind. */
interface World {
  /** The project. */
  project: ProjectRow;
  /** A Client at a company with Work access. */
  worker: Actor;
  /** A Client at a company with Follow access. */
  follower: Actor;
  /** A Support staff member on the project: works on requests and the project. */
  staff: Actor;
  /** A Finance staff member on the project: reads requests, works on neither. */
  finance: Actor;
  /** A Manager who isn't on the project: works on requests, not on the project. */
  manager: Actor;
  /** A Support staff member who isn't on the project: doesn't see it. */
  otherStaff: Actor;
  /** A Client at a company without access to the project. */
  outsider: Actor;
  /** A request of the company with Work access. */
  workRequest: { id: string; number: number };
  /** A request of the company without access. */
  outsideRequest: { id: string; number: number };
  /** An internal request. */
  internalRequest: { id: string; number: number };
  /** The company with Work access. */
  workCompanyId: string;
}

let world: World;
let prefix: string;

beforeEach(async () => {
  await turnOnProjects(db);
  const project = await storeProject(db, {});
  const work = await companyPersonOf(db, project.id, 'work', 'client');
  const follow = await companyPersonOf(db, project.id, 'follow', 'client');
  const outside = await createCompany(db);
  await storeTask(db, project.id, { title: 'Relaunch the website', lastActivityAt: new Date(0) });
  await storeTask(db, project.id, { title: 'Replace the hero image' });
  world = {
    project,
    worker: work.person,
    follower: follow.person,
    staff: await staffMemberOf(db, project.id, 'support'),
    finance: await staffMemberOf(db, project.id, 'finance'),
    manager: await staffActor(db, 'manager'),
    otherStaff: await staffActor(db, 'support'),
    outsider: await memberActor(db, outside.id, 'client'),
    workRequest: await storeRequest(db, work.companyId, { title: 'The printer is broken' }),
    outsideRequest: await storeRequest(db, outside.id, { title: 'The scanner is slow' }),
    internalRequest: await storeRequest(db, null, { title: 'Renew the certificates' }),
    workCompanyId: work.companyId,
  };
  prefix = await getRequestPrefix(db);
});

/**
 * A task of the world's project by its number.
 *
 * @param number - Its number.
 * @returns Its reference, e.g. `WEB-2`.
 */
const ref = (number: number) => `${world.project.key}-${number}`;

/**
 * A request's number as the staff see it.
 *
 * @param found - The request.
 * @param found.number - Its number.
 * @returns Its reference, e.g. `AD-142`.
 */
const number = (found: { number: number }) => formatRequestNumber(prefix, found.number);

/**
 * How a change ends.
 *
 * @param run - The change.
 * @returns What it returned as JSON, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await run());
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/**
 * The links stored, as "task request", by the task's number and the request's.
 *
 * @returns The links.
 */
async function storedLinks(): Promise<string[]> {
  const rows = await db
    .select({ taskNumber: task.number, requestNumber: request.number })
    .from(taskRequestLink)
    .innerJoin(task, eq(task.id, taskRequestLink.taskId))
    .innerJoin(request, eq(request.id, taskRequestLink.requestId))
    .orderBy(task.number, request.number);
  return rows.map(({ taskNumber, requestNumber }) => `${taskNumber} ${requestNumber}`);
}

describe('linkRequestToTask and linkTaskToRequest', () => {
  it('links a request to a task from either page, once, without an entry on either side', async () => {
    expect(
      await linkRequestToTask(ctx, world.staff, {
        task: ref(1),
        request: number(world.workRequest),
      }),
    ).toEqual({ changed: true, request: number(world.workRequest) });
    expect(
      await linkRequestToTask(ctx, world.staff, {
        task: ref(1),
        request: String(world.workRequest.number),
      }),
    ).toEqual({ changed: false, request: number(world.workRequest) });
    expect(
      await linkTaskToRequest(ctx, world.staff, {
        request: String(world.internalRequest.number),
        task: ref(2).toLowerCase(),
      }),
    ).toEqual({ changed: true, task: ref(2) });
    expect(await storedLinks()).toEqual([
      `1 ${world.workRequest.number}`,
      `2 ${world.internalRequest.number}`,
    ]);
    const [stored] = await db
      .select({ createdBy: taskRequestLink.createdBy })
      .from(taskRequestLink)
      .where(eq(taskRequestLink.requestId, world.workRequest.id));
    expect(stored?.createdBy).toBe(world.staff.id);
    expect(await db.select().from(taskEntry)).toEqual([]);
    expect(await db.select().from(requestEntry)).toEqual([]);
    const [first] = await db.select().from(task).where(eq(task.number, 1));
    expect(first?.lastActivityAt).toEqual(new Date(0));
  });

  it('lets only the staff who work on requests and the project link them', async () => {
    /**
     * Someone's linking of the company's request to task 1.
     *
     * @param actor - Who links it.
     * @returns How it ended.
     */
    const link = (actor: Actor) =>
      outcome(() =>
        linkRequestToTask(ctx, actor, { task: ref(1), request: number(world.workRequest) }),
      );
    expect(await link(world.worker)).toBe('forbidden: errors.forbidden');
    expect(await link(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await link(world.finance)).toBe('forbidden: errors.forbidden');
    expect(await link(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await link(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await link(world.outsider)).toBe('not_found: errors.notFound');
    expect(await link(signedInAs(world.worker, world.staff))).toMatch(/^signed_in_as/);
    /**
     * Someone's linking of task 1 to the company's request, from its page.
     *
     * @param actor - Who links it.
     * @returns How it ended.
     */
    const fromRequest = (actor: Actor) =>
      outcome(() =>
        linkTaskToRequest(ctx, actor, {
          request: String(world.workRequest.number),
          task: ref(1),
        }),
      );
    expect(await fromRequest(world.worker)).toBe('forbidden: errors.forbidden');
    expect(await fromRequest(world.finance)).toBe('forbidden: errors.forbidden');
    // A task of a project they don't work on is one there isn't.
    expect(await fromRequest(world.manager)).toBe('invalid: errors.tasks.requests.unknownTask');
    expect(await fromRequest(world.otherStaff)).toBe('invalid: errors.tasks.requests.unknownTask');
    expect(await fromRequest(world.outsider)).toBe('not_found: errors.notFound');
    expect(await storedLinks()).toEqual([]);
  });

  it('refuses a request or a task there isn’t, and a deactivated company', async () => {
    /**
     * Linking what was typed to task 1.
     *
     * @param typed - The request, as typed.
     * @returns How it ended.
     */
    const link = (typed: string) =>
      outcome(() => linkRequestToTask(ctx, world.staff, { task: ref(1), request: typed }));
    expect(await link('999999')).toBe('invalid: errors.links.unknown');
    expect(await link('the printer')).toBe('invalid: errors.links.unknown');
    await expect(
      linkRequestToTask(ctx, world.staff, { task: ref(1), request: ' ' }),
    ).rejects.toBeInstanceOf(ZodError);
    /**
     * Linking what was typed to the company's request.
     *
     * @param typed - The task, as typed.
     * @returns How it ended.
     */
    const fromRequest = (typed: string) =>
      outcome(() =>
        linkTaskToRequest(ctx, world.staff, {
          request: String(world.workRequest.number),
          task: typed,
        }),
      );
    expect(await fromRequest('1')).toBe('invalid: errors.tasks.requests.unknownTask');
    expect(await fromRequest(ref(99))).toBe('invalid: errors.tasks.requests.unknownTask');
    const elsewhere = await storeProject(db, {});
    await storeTask(db, elsewhere.id);
    expect(await fromRequest(`${elsewhere.key}-1`)).toBe(
      'invalid: errors.tasks.requests.unknownTask',
    );
    await deactivateCompany(db, world.workCompanyId);
    expect(await link(number(world.workRequest))).toBe('invalid: errors.companyDeactivated');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await link(number(world.internalRequest))).toBe('not_found: errors.notFound');
    expect(await storedLinks()).toEqual([]);
  });

  it('reads a task’s number as a task’s own dialogs do, with its key', async () => {
    /**
     * Linking what was typed to the company's request.
     *
     * @param typed - The task, as typed.
     * @returns How it ended.
     */
    const fromRequest = (typed: string) =>
      outcome(() =>
        linkTaskToRequest(ctx, world.staff, {
          request: String(world.workRequest.number),
          task: typed,
        }),
      );
    expect(await fromRequest(`${world.project.key.toLowerCase()} 1`)).toBe(
      JSON.stringify({ changed: true, task: ref(1) }),
    );
    expect(await fromRequest(`#${ref(1)}`)).toBe(JSON.stringify({ changed: false, task: ref(1) }));
    expect(await fromRequest('#1')).toBe('invalid: errors.tasks.requests.unknownTask');
  });

  it('refuses every change while the project is archived', async () => {
    await linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(world.workRequest) });
    await db
      .update(projectTable)
      .set({ archivedAt: new Date() })
      .where(eq(projectTable.id, world.project.id));
    const archived = 'invalid: errors.projects.archived';
    expect(
      await outcome(() =>
        linkRequestToTask(ctx, world.staff, { task: ref(2), request: number(world.workRequest) }),
      ),
    ).toBe(archived);
    expect(
      await outcome(() =>
        linkTaskToRequest(ctx, world.staff, {
          request: String(world.internalRequest.number),
          task: ref(2),
        }),
      ),
    ).toBe(archived);
    expect(
      await outcome(() =>
        unlinkRequestAndTask(ctx, world.staff, {
          task: ref(1),
          request: number(world.workRequest),
        }),
      ),
    ).toBe(archived);
    // The pages read the link, and offer neither Remove nor the project to make a task in.
    const page = await tasksOfRequestPage(ctx, world.staff, String(world.workRequest.number));
    expect(page.tasks.map(({ reference, mayRemove }) => [reference, mayRemove])).toEqual([
      [ref(1), false],
    ]);
    expect(page.projects).toEqual([]);
    expect((await requestsOfTask(ctx, world.staff, ref(1))).mayLink).toBe(false);
    expect(await storedLinks()).toEqual([`1 ${world.workRequest.number}`]);
  });

  it(`refuses a task with ${MAX_REQUESTS_PER_TASK} requests and a request with ${MAX_TASKS_PER_REQUEST} tasks`, async () => {
    const [first, second] = await db
      .select({ id: task.id })
      .from(task)
      .where(eq(task.projectId, world.project.id))
      .orderBy(task.number);
    if (!first || !second) {
      throw new Error('The tasks were not stored.');
    }
    for (let n = 0; n < MAX_REQUESTS_PER_TASK; n += 1) {
      // eslint-disable-next-line no-await-in-loop -- Numbered in order.
      const other = await storeRequest(db, world.workCompanyId);
      // eslint-disable-next-line no-await-in-loop -- One after the other.
      await db.insert(taskRequestLink).values({ taskId: first.id, requestId: other.id });
    }
    expect(
      await outcome(() =>
        linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(world.workRequest) }),
      ),
    ).toBe('invalid: errors.tasks.requests.full');
    for (let n = 0; n < MAX_TASKS_PER_REQUEST; n += 1) {
      // eslint-disable-next-line no-await-in-loop -- Numbered in order.
      const other = await storeTask(db, world.project.id);
      // eslint-disable-next-line no-await-in-loop -- One after the other.
      await db
        .insert(taskRequestLink)
        .values({ taskId: other.id, requestId: world.workRequest.id });
    }
    await expect(
      linkRequestToTask(ctx, world.staff, { task: ref(2), request: number(world.workRequest) }),
    ).rejects.toMatchObject({
      key: 'errors.tasks.requests.requestFull',
      values: { request: number(world.workRequest) },
    });
    // The request's page says it's full to whoever may link, counting every link.
    const page = await tasksOfRequestPage(ctx, world.staff, String(world.workRequest.number));
    expect(page.full).toBe(true);
    expect(
      (await tasksOfRequestPage(ctx, world.worker, String(world.workRequest.number))).full,
    ).toBe(false);
  });

  it('locks the request, so two links to it at once count each other', async () => {
    const [second] = await db.select({ id: task.id }).from(task).where(eq(task.number, 2));
    if (!second) {
      throw new Error('The task was not stored.');
    }
    for (let n = 0; n < MAX_TASKS_PER_REQUEST - 1; n += 1) {
      // eslint-disable-next-line no-await-in-loop -- Numbered in order.
      const other = await storeTask(db, world.project.id);
      // eslint-disable-next-line no-await-in-loop -- One after the other.
      await db
        .insert(taskRequestLink)
        .values({ taskId: other.id, requestId: world.workRequest.id });
    }
    const { second: later } = await atTheSameMoment(
      db,
      async (tx) => {
        // Another task taking the request's last place, holding its row.
        await tx
          .select({ id: request.id })
          .from(request)
          .where(eq(request.id, world.workRequest.id))
          .for('no key update');
        await tx
          .insert(taskRequestLink)
          .values({ taskId: second.id, requestId: world.workRequest.id });
      },
      () =>
        linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(world.workRequest) }),
    );
    expect(later).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.tasks.requests.requestFull' },
    });
  });
});

describe('unlinkRequestAndTask', () => {
  it('removes a link from either side, and changes nothing the second time', async () => {
    await linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(world.workRequest) });
    const input = { task: ref(1), request: String(world.workRequest.number) };
    expect(await outcome(() => unlinkRequestAndTask(ctx, world.worker, input))).toBe(
      'forbidden: errors.forbidden',
    );
    expect(await outcome(() => unlinkRequestAndTask(ctx, world.manager, input))).toBe(
      'forbidden: errors.forbidden',
    );
    expect(await unlinkRequestAndTask(ctx, world.staff, input)).toEqual({
      changed: true,
      request: number(world.workRequest),
      task: input.task,
    });
    expect(await unlinkRequestAndTask(ctx, world.staff, input)).toMatchObject({ changed: false });
    expect(await storedLinks()).toEqual([]);
  });

  it('goes with the request when it’s deleted', async () => {
    await linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(world.workRequest) });
    await db.delete(request).where(eq(request.id, world.workRequest.id));
    expect(await storedLinks()).toEqual([]);
  });
});

describe('reading the links', () => {
  beforeEach(async () => {
    for (const found of [world.workRequest, world.outsideRequest, world.internalRequest]) {
      // eslint-disable-next-line no-await-in-loop -- One after the other.
      await linkRequestToTask(ctx, world.staff, { task: ref(1), request: number(found) });
    }
  });

  it('shows a task’s requests only to their readers, with the company only to the staff', async () => {
    const forStaff = await requestsOfTask(ctx, world.staff, ref(1));
    expect(forStaff).toMatchObject({ prefix, staff: true, mayLink: true });
    expect(
      forStaff.requests.map(({ number: n, company, mayRemove }) => [n, company, mayRemove]),
    ).toEqual([
      [world.workRequest.number, 'Adiutor Tests', true],
      [world.outsideRequest.number, 'Adiutor Tests', true],
      [world.internalRequest.number, null, true],
    ]);
    expect(forStaff.requests[0]).not.toHaveProperty('id');

    const forWorker = await requestsOfTask(ctx, world.worker, ref(1));
    expect(forWorker).toMatchObject({ staff: false, mayLink: false });
    expect(forWorker.requests).toEqual([
      {
        number: world.workRequest.number,
        title: 'The printer is broken',
        status: 'open',
        audience: 'contributor',
        company: null,
        mayRemove: false,
      },
    ]);
    expect((await requestsOfTask(ctx, world.follower, ref(1))).requests).toEqual([]);
    // Finance reads every request, and changes none of the links.
    const forFinance = await requestsOfTask(ctx, world.finance, ref(1));
    expect(forFinance.mayLink).toBe(false);
    expect(forFinance.requests.map(({ mayRemove }) => mayRemove)).toEqual([false, false, false]);
    await expect(requestsOfTask(ctx, world.outsider, ref(1))).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('shows a request’s tasks only in projects its reader sees, and nothing while projects are off', async () => {
    const forStaff = await tasksOfRequestPage(ctx, world.staff, String(world.workRequest.number));
    expect(forStaff).toEqual({
      tasks: [
        {
          reference: ref(1),
          title: 'Relaunch the website',
          status: 'todo',
          project: world.project.name,
          mayRemove: true,
        },
      ],
      projects: [{ key: world.project.key, name: world.project.name }],
      full: false,
    });
    const forWorker = await tasksOfRequestPage(ctx, world.worker, String(world.workRequest.number));
    expect(forWorker.tasks.map(({ reference, mayRemove }) => [reference, mayRemove])).toEqual([
      [ref(1), false],
    ]);
    expect(forWorker.projects).toEqual([]);
    // A company without access to the project sees the request, not the task.
    expect(
      await tasksOfRequestPage(ctx, world.outsider, String(world.outsideRequest.number)),
    ).toEqual({ tasks: [], projects: [], full: false });
    // A manager sees every project and works on none of them.
    const forManager = await tasksOfRequestPage(
      ctx,
      world.manager,
      String(world.internalRequest.number),
    );
    expect(forManager.tasks.map(({ mayRemove }) => mayRemove)).toEqual([false]);
    expect(forManager.projects).toEqual([]);
    expect(
      (await tasksOfRequestPage(ctx, world.otherStaff, String(world.workRequest.number))).tasks,
    ).toEqual([]);
    await expect(
      tasksOfRequestPage(ctx, world.worker, String(world.internalRequest.number)),
    ).rejects.toMatchObject({ code: 'not_found' });
    await saveSettings(db, { 'projects.enabled': false });
    expect(await tasksOfRequestPage(ctx, world.staff, String(world.workRequest.number))).toEqual({
      tasks: [],
      projects: [],
      full: false,
    });
  });

  it('offers no change to a deactivated company’s links, on either page', async () => {
    await deactivateCompany(db, world.workCompanyId);
    const onTask = await requestsOfTask(ctx, world.staff, ref(1));
    // Only the deactivated company's request loses its Remove.
    expect(
      onTask.requests.map(
        ({ number: n, mayRemove }) => mayRemove === (n !== world.workRequest.number),
      ),
    ).not.toContain(false);
    expect(onTask.requests.map(({ number: n }) => n)).toContain(world.workRequest.number);
    const onRequest = await tasksOfRequestPage(ctx, world.staff, String(world.workRequest.number));
    expect(onRequest.tasks.map(({ mayRemove }) => mayRemove)).toEqual([false]);
    expect(onRequest.projects).toEqual([]);
  });

  it('refuses a company deactivated after the request was found, under the lock', async () => {
    const found = await requestToLink(ctx, world.staff, number(world.workRequest));
    await deactivateCompany(db, world.workCompanyId);
    await expect(
      db.transaction((tx) => lockRequestToLink(tx, world.staff, found)),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.companyDeactivated' });
  });
});

describe('turning a request into a task', () => {
  it('fills in the form from the request, with mentions as names and no staff links', async () => {
    const mention = await db
      .insert(requestMention)
      .values({ requestId: world.workRequest.id, userId: world.worker.id, side: 'company' })
      .returning({ id: requestMention.id });
    const [row] = mention;
    if (!row) {
      throw new Error('The mention was not stored.');
    }
    await db
      .update(request)
      .set({
        description: `${storedMentionMarker(row.id)} sees blank pages, see [the users](${ctx.baseUrl}/admin)`,
        descriptionFormat: 'markdown',
      })
      .where(eq(request.id, world.workRequest.id));
    const filled = await requestForNewTask(ctx, world.staff, {
      project: world.project.key,
      request: String(world.workRequest.number),
    });
    expect(filled).toMatchObject({
      number: world.workRequest.number,
      reference: number(world.workRequest),
      title: 'The printer is broken',
    });
    // The name is written as text: Markdown's escapes aside, it reads as it is.
    expect(filled?.description.replaceAll('\\', '')).toContain(`@${world.worker.name}`);
    expect(filled?.description).not.toContain('mention:');
    expect(filled?.description).toContain('the users');
    expect(filled?.description).not.toContain(`${ctx.baseUrl}/admin`);
    expect(filled?.internal).toBe(false);
  });

  it('keeps names as text and leaves no mention behind, so the task mentions nobody', async () => {
    const [row] = await db
      .insert(requestMention)
      .values({ requestId: world.workRequest.id, userId: world.worker.id, side: 'company' })
      .returning({ id: requestMention.id });
    if (!row) {
      throw new Error('The mention was not stored.');
    }
    await db.update(user).set({ name: 'Pat *Bold*' }).where(eq(user.id, world.worker.id));
    // A key written as a mention that named nobody stays in the stored text as it was typed.
    const planted = writtenMentionMarker('Sam', 'a'.repeat(MENTION_KEY_LENGTH));
    await db
      .update(request)
      .set({
        description: `${storedMentionMarker(row.id)} and ${planted} see blank pages`,
        descriptionFormat: 'markdown',
      })
      .where(eq(request.id, world.workRequest.id));
    const filled = await requestForNewTask(ctx, world.staff, {
      project: world.project.key,
      request: String(world.workRequest.number),
    });
    expect(filled?.description).toBe(String.raw`@Pat \*Bold\* and @Sam see blank pages`);
    const internal = await requestForNewTask(ctx, world.staff, {
      project: world.project.key,
      request: String(world.internalRequest.number),
    });
    expect(internal?.internal).toBe(true);
  });

  it('fills in nothing for someone who may not, or a request there isn’t', async () => {
    /**
     * The form someone gets for the company's request.
     *
     * @param actor - Who opens it.
     * @param typed - The request's number in the address.
     * @returns What the form is filled in with.
     */
    const form = (actor: Actor, typed = String(world.workRequest.number)) =>
      requestForNewTask(ctx, actor, { project: world.project.key, request: typed });
    expect(await form(world.worker)).toBeNull();
    expect(await form(world.manager)).toBeNull();
    expect(await form(world.outsider)).toBeNull();
    expect(await form(world.staff, '999999')).toBeNull();
    expect(await form(world.staff, 'the printer')).toBeNull();
    expect(await form(signedInAs(world.staff, world.manager))).toBeNull();
  });

  it('creates the task linked to the request, and leaves the request as it was', async () => {
    const [before] = await db.select().from(request).where(eq(request.id, world.workRequest.id));
    const created = await createTaskFromRequest(
      ctx,
      world.staff,
      {
        project: world.project.key,
        title: 'Fix the printer',
        description: 'It prints blank pages.',
        priority: 'normal',
        due: '',
      },
      String(world.workRequest.number),
    );
    expect(created).toEqual({ reference: ref(3) });
    expect(await storedLinks()).toEqual([`3 ${world.workRequest.number}`]);
    const [after] = await db.select().from(request).where(eq(request.id, world.workRequest.id));
    expect(after).toEqual(before);
    expect(
      await db
        .select()
        .from(requestEntry)
        .where(and(eq(requestEntry.requestId, world.workRequest.id))),
    ).toEqual([]);
  });

  it('creates nothing when the request can’t be linked by them anymore', async () => {
    const form = {
      project: world.project.key,
      title: 'Fix the printer',
      description: '',
      priority: 'normal',
      due: '',
    };
    expect(
      await outcome(() =>
        createTaskFromRequest(ctx, world.worker, form, String(world.workRequest.number)),
      ),
    ).toBe('forbidden: errors.forbidden');
    await deactivateCompany(db, world.workCompanyId);
    expect(
      await outcome(() =>
        createTaskFromRequest(ctx, world.staff, form, String(world.workRequest.number)),
      ),
    ).toBe('invalid: errors.tasks.requests.unavailable');
    expect(await outcome(() => createTaskFromRequest(ctx, world.staff, form, '999999'))).toBe(
      'invalid: errors.tasks.requests.unavailable',
    );
    expect(await db.select().from(task).where(eq(task.projectId, world.project.id))).toHaveLength(
      2,
    );
  });
});
