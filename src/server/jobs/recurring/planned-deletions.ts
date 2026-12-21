/**
 * @file The job that deletes the projects whose planned deletion is due,
 * hourly (decision 0100). It's above the projects and the tasks, which each
 * delete their own: a project's tasks go a few at a time, each few in a
 * transaction of their own, then its labels, its milestones and the project.
 * A run that stops halfway is safe: the next one goes on where it stopped,
 * and the project is "not found" for everyone meanwhile. One that fails
 * doesn't hold up the others: the run goes on with the next and counts as
 * failed, and the next run tries it again. It does nothing while projects
 * are turned off, when nobody could have cancelled.
 */
import type { ServiceContext } from '../../context';
import {
  finishProjectDeletion,
  lockProjectBeingDeleted,
  nextProjectToDelete,
  startProjectDeletion,
} from '../../projects';
import { eraseNextTasks } from '../../tasks';
import { defineRecurringJob } from '../define';

/** How many tasks one transaction deletes, which keeps it to a second or so. */
const TASKS_AT_ONCE = 25;

/**
 * Deletes one project whose deletion is due, as far as the run has time.
 *
 * @param ctx - Service context.
 * @param projectId - The project.
 * @param hasTime - Whether the run may start another piece of work.
 * @param counted - What the run has deleted so far, which this adds to as it
 *   goes, so what was deleted before a failure counts too.
 * @param counted.deletedProjects - How many projects.
 * @param counted.deletedTasks - How many tasks.
 */
async function deleteProject(
  ctx: ServiceContext,
  projectId: string,
  hasTime: () => boolean,
  counted: { deletedProjects: number; deletedTasks: number },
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

export default defineRecurringJob({
  name: 'planned-deletions',
  schedule: '20 * * * *',
  /**
   * Deletes what's due, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options.
   * @param options.deadline - When to stop starting new work.
   * @returns How many projects and tasks it deleted, and that it failed when a project did.
   */
  run: async (ctx, { deadline }) => {
    const counted = { deletedProjects: 0, deletedTasks: 0 };
    let failed = 0;
    const passed: string[] = [];
    /**
     * Whether the run may start another piece of work.
     *
     * @returns Whether the deadline is still ahead.
     */
    const hasTime = () => Date.now() < deadline.getTime();
    while (hasTime()) {
      // eslint-disable-next-line no-await-in-loop -- one project after the other
      const projectId = await nextProjectToDelete(ctx, passed);
      if (projectId === null) {
        break;
      }
      passed.push(projectId);
      try {
        // eslint-disable-next-line no-await-in-loop -- one project after the other
        await deleteProject(ctx, projectId, hasTime, counted);
      } catch (error) {
        failed += 1;
        // eslint-disable-next-line no-console -- The job has no caller to report one failure to.
        console.error(`Deleting project ${projectId} failed; the next run tries again`, error);
      }
    }
    return {
      summary: counted,
      ...(failed > 0 && {
        failure: `Projects that couldn't be deleted: ${failed}; the next run tries them again`,
      }),
    };
  },
});
