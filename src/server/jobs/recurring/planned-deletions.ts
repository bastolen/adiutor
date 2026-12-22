/**
 * @file The job that deletes the projects (decision 0100) and companies
 * (decision 0104) whose planned deletion is due, hourly. It's above the
 * modules that each delete their own: a project's tasks go a few at a time,
 * each few in a transaction of their own, then its labels, its milestones
 * and the project; a company's requests go the same way, then, when that was
 * chosen, the accounts of the people who were only there, one at a time,
 * each told as deleting an account tells them, then the company. A run that
 * stops halfway is safe: the next one goes on where it stopped, and what's
 * being deleted is "not found" for everyone meanwhile. One that fails
 * doesn't hold up the others: the run goes on with the next and counts as
 * failed, and the next run tries it again. It deletes no project while
 * projects are turned off, when nobody could have cancelled.
 */
import { sendAccountDeletedNotice } from '../../auth/security-notices';
import type { ServiceContext } from '../../context';
import {
  accountsGoneFrom,
  eraseNextAccountOf,
  finishCompanyDeletion,
  lockCompanyBeingDeleted,
  nextCompanyToDelete,
  startCompanyDeletion,
} from '../../people/company-deletion';
import {
  finishProjectDeletion,
  lockProjectBeingDeleted,
  nextProjectToDelete,
  startProjectDeletion,
} from '../../projects';
import { eraseNextRequestsOf } from '../../requests';
import { eraseNextTasks } from '../../tasks';
import { defineRecurringJob } from '../define';

/** How many tasks one transaction deletes, which keeps it to a second or so. */
const TASKS_AT_ONCE = 25;

/** How many requests one transaction deletes, which keeps it to a second or so. */
const REQUESTS_AT_ONCE = 25;

/** What a run has deleted so far. */
interface Counted {
  /** Projects. */
  deletedProjects: number;
  /** Tasks. */
  deletedTasks: number;
  /** Companies. */
  deletedCompanies: number;
  /** Requests of companies. */
  deletedRequests: number;
  /** Accounts of people who were only at a deleted company. */
  deletedAccounts: number;
}

/**
 * Deletes one project whose deletion is due, as far as the run has time.
 *
 * @param ctx - Service context.
 * @param projectId - The project.
 * @param hasTime - Whether the run may start another piece of work.
 * @param counted - What the run has deleted so far, which this adds to as it
 *   goes, so what was deleted before a failure counts too.
 */
async function deleteProject(
  ctx: ServiceContext,
  projectId: string,
  hasTime: () => boolean,
  counted: Counted,
): Promise<void> {
  if (!(await startProjectDeletion(ctx, projectId))) {
    return;
  }
  while (hasTime()) {
    // eslint-disable-next-line no-await-in-loop -- a few tasks at a time, until the deadline
    const erased = await ctx.db.transaction(async (tx) =>
      (await lockProjectBeingDeleted(tx, projectId))
        ? eraseNextTasks(tx, projectId, TASKS_AT_ONCE)
        : 0,
    );
    if (erased === 0) {
      // eslint-disable-next-line no-await-in-loop -- the project, after its last task
      const finished = await finishProjectDeletion(ctx, projectId);
      Object.assign(counted, { deletedProjects: counted.deletedProjects + (finished ? 1 : 0) });
      return;
    }
    Object.assign(counted, { deletedTasks: counted.deletedTasks + erased });
  }
}

/**
 * Deletes one company whose deletion is due, as far as the run has time: its
 * requests, then the accounts that go with it, then the company.
 *
 * @param ctx - Service context.
 * @param companyId - The company.
 * @param hasTime - Whether the run may start another piece of work.
 * @param counted - What the run has deleted so far, which this adds to as it
 *   goes, so what was deleted before a failure counts too.
 */
async function deleteCompany(
  ctx: ServiceContext,
  companyId: string,
  hasTime: () => boolean,
  counted: Counted,
): Promise<void> {
  if (!(await startCompanyDeletion(ctx, companyId))) {
    return;
  }
  while (hasTime()) {
    // eslint-disable-next-line no-await-in-loop -- a few requests at a time, until the deadline
    const erased = await ctx.db.transaction(async (tx) =>
      (await lockCompanyBeingDeleted(tx, companyId))
        ? eraseNextRequestsOf(tx, companyId, REQUESTS_AT_ONCE)
        : 0,
    );
    if (erased === 0) {
      break;
    }
    Object.assign(counted, { deletedRequests: counted.deletedRequests + erased });
  }
  while (hasTime()) {
    // eslint-disable-next-line no-await-in-loop -- one account at a time, until the deadline
    const account = await eraseNextAccountOf(ctx, companyId);
    if (!account) {
      break;
    }
    Object.assign(counted, { deletedAccounts: counted.deletedAccounts + 1 });
    // Once its deletion has committed, as deleting one account tells them.
    const { email, ...saved } = account;
    // eslint-disable-next-line no-await-in-loop -- the email of the account just deleted
    await sendAccountDeletedNotice(ctx, email, saved);
  }
  if (!hasTime() || !(await accountsGoneFrom(ctx.db, companyId))) {
    return;
  }
  const finished = await finishCompanyDeletion(ctx, companyId);
  Object.assign(counted, { deletedCompanies: counted.deletedCompanies + (finished ? 1 : 0) });
}

/**
 * Deletes what's due of one kind, one after the other, until the deadline.
 *
 * @param next - Finds the next one, passing over those this run is done with.
 * @param deleteOne - Deletes one.
 * @param hasTime - Whether the run may start another piece of work.
 * @param kind - What it is, for the log.
 * @returns How many failed.
 */
async function deleteEach(
  next: (passed: string[]) => Promise<string | null>,
  deleteOne: (id: string) => Promise<void>,
  hasTime: () => boolean,
  kind: string,
): Promise<number> {
  let failed = 0;
  const passed: string[] = [];
  while (hasTime()) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    const id = await next(passed);
    if (id === null) {
      break;
    }
    passed.push(id);
    try {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await deleteOne(id);
    } catch (error) {
      failed += 1;
      // eslint-disable-next-line no-console -- The job has no caller to report one failure to.
      console.error(`Deleting ${kind} ${id} failed; the next run tries again`, error);
    }
  }
  return failed;
}

export default defineRecurringJob({
  name: 'planned-deletions',
  schedule: '20 * * * *',
  /**
   * Deletes what's due, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options.
   * @param options.deadline - When to stop starting new work.
   * @returns How many projects, tasks, companies, requests and accounts it deleted, and that it
   *   failed when a project or a company did.
   */
  run: async (ctx, { deadline }) => {
    const counted: Counted = {
      deletedProjects: 0,
      deletedTasks: 0,
      deletedCompanies: 0,
      deletedRequests: 0,
      deletedAccounts: 0,
    };
    /**
     * Whether the run may start another piece of work.
     *
     * @returns Whether the deadline is still ahead.
     */
    const hasTime = () => Date.now() < deadline.getTime();
    const failedProjects = await deleteEach(
      (passed) => nextProjectToDelete(ctx, passed),
      (id) => deleteProject(ctx, id, hasTime, counted),
      hasTime,
      'project',
    );
    const failedCompanies = await deleteEach(
      (passed) => nextCompanyToDelete(ctx, passed),
      (id) => deleteCompany(ctx, id, hasTime, counted),
      hasTime,
      'company',
    );
    const failed = failedProjects + failedCompanies;
    return {
      summary: counted,
      ...(failed > 0 && {
        failure: `Projects or companies that couldn't be deleted: ${failed}; the next run tries them again`,
      }),
    };
  },
});
