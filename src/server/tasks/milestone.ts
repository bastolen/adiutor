/**
 * @file A task's milestone (decision 0088): whoever works on the project
 * (`project:work`, `mayChangeMilestoneAndLabels`) puts a task in one of its
 * project's milestones, moves it to another or takes it out
 * ({@link setTaskMilestone}). A task is in one milestone or none, and only
 * ever its own project's; a closed milestone takes no new tasks, and those
 * in it stay. Every reader of the task sees its milestone.
 *
 * The milestones are the projects module's: this file reads them only
 * through its API (`findProjectMilestone`, `milestonesByIds`), and owns only
 * `task.milestone_id` and the `milestone` entries of a task's history. A
 * change reads the milestone while `changeTask` holds the project's row
 * `FOR SHARE`, so closing it, which takes that row `FOR NO KEY UPDATE`,
 * takes turns with putting a task in it.
 */
import { eq, isNull, type SQL } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { task, taskEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { NO_MILESTONE_FILTER } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { findProjectMilestone, type MilestoneSummary, milestonesByIds } from '../projects';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import type { TaskChangeResult } from './status';

/** A milestone as a task's readers see it: its page, its history and the lists. */
export interface TaskMilestoneView {
  /** Its ID, which the page sends back to put a task in it, or to filter by it. */
  id: string;
  /** Its name. */
  name: string;
  /** The day it's due (`YYYY-MM-DD`), or `null` for none. */
  dueOn: string | null;
  /** Whether it's closed: it takes no new tasks, and those in it stay. */
  closed: boolean;
}

/**
 * What a task's readers see of a milestone.
 *
 * @param found - The milestone, as the projects module reads it.
 * @returns The view.
 */
export function milestoneView(found: MilestoneSummary): TaskMilestoneView {
  return { id: found.id, name: found.name, dueOn: found.dueOn, closed: found.closed };
}

/**
 * A milestone a task's row or its history names, as its readers see it:
 * only one of the task's own project, whatever a row says.
 *
 * @param milestones - The milestones read (`milestonesByIds`).
 * @param projectId - The task's project.
 * @param id - The milestone's ID, or `null`.
 * @returns The milestone, or `null` for none.
 */
export function milestoneOfProject(
  milestones: ReadonlyMap<string, MilestoneSummary>,
  projectId: string,
  id: string | null,
): TaskMilestoneView | null {
  const found = id === null ? undefined : milestones.get(id);
  return found?.projectId === projectId ? milestoneView(found) : null;
}

/**
 * Reads the milestones of tasks for a list (a project's Tasks table, its
 * board, My tasks): each task's own, only one of its own project.
 *
 * @param db - Database client.
 * @param tasks - The tasks, each with its project and the milestone its row names.
 * @returns Each task's milestone by its ID; a task in none is left out.
 */
export async function milestonesOfTasks(
  db: DatabaseOrTransaction,
  tasks: readonly { id: string; projectId: string; milestoneId: string | null }[],
): Promise<Map<string, TaskMilestoneView>> {
  const milestones = await milestonesByIds(
    db,
    tasks.flatMap(({ milestoneId }) => (milestoneId === null ? [] : [milestoneId])),
  );
  return new Map(
    tasks.flatMap(({ id, projectId, milestoneId }) => {
      const found = milestoneOfProject(milestones, projectId, milestoneId);
      return found ? [[id, found] as const] : [];
    }),
  );
}

/**
 * The condition of the Milestone filter of a project's Tasks table and
 * board: `none` (`NO_MILESTONE_FILTER`) for the tasks in no milestone, or the
 * ID of one of the project's milestones, open or closed, for the tasks in
 * it. Anything else is no filter.
 *
 * @param db - Database client.
 * @param projectId - The tasks' project.
 * @param value - The filter asked for.
 * @returns The condition, or nothing for every task.
 */
export async function milestoneCondition(
  db: DatabaseOrTransaction,
  projectId: string,
  value: string | null | undefined,
): Promise<SQL | undefined> {
  if (value === NO_MILESTONE_FILTER) {
    return isNull(task.milestoneId);
  }
  if (typeof value !== 'string' || value === '') {
    return undefined;
  }
  const found = await findProjectMilestone(db, projectId, value);
  return found ? eq(task.milestoneId, found.id) : undefined;
}

/**
 * Puts a task in one of its project's milestones, moves it to another, or
 * takes it out of the one it's in. The change is made from the milestone the
 * page showed (`from`), and refused when the task's milestone changed
 * meanwhile, so nobody overwrites a change they never saw.
 *
 * Only an open milestone of the task's own project takes it: a milestone of
 * another project, an ID no milestone has, or anything else gets one answer
 * (`errors.tasks.milestones.unknown`), and a closed one is refused
 * (`errors.tasks.milestones.closed`), though a task in a closed milestone
 * stays in it. Both are checked while `changeTask` holds the project's row,
 * so a milestone closed at the same moment either takes the task first or
 * refuses it. A change leaves a `milestone` entry in the history, naming the
 * milestone the task left and the one it went to, and moves its last
 * activity; choosing the milestone it's in changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.milestone - The milestone's ID, or `''` to take the task out of the one it's in.
 * @param input.from - The milestone the page showed: its ID, or `''` for none.
 * @returns Whether it changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, for a milestone that isn't the project's (`errors.tasks.milestones.unknown`) or that's
 *   closed (`errors.tasks.milestones.closed`), `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`, `conflict` when its milestone isn't `from` anymore
 *   (`errors.tasks.milestones.changed`).
 */
export async function setTaskMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; milestone: string; from: string },
): Promise<TaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const current = locked.task.milestoneId;
    if ((current ?? '') !== input.from) {
      throw new ServiceError('conflict', 'errors.tasks.milestones.changed');
    }
    let to: MilestoneSummary | null = null;
    if (input.milestone !== '') {
      // As it is while the project's row is held: closing it takes turns with this.
      to = await findProjectMilestone(tx, locked.project.id, input.milestone);
      if (to === null) {
        throw new ServiceError('invalid', 'errors.tasks.milestones.unknown');
      }
    }
    // The milestone it's in, also a closed one, which it may stay in.
    if ((to?.id ?? null) === current) {
      return { changed: false };
    }
    if (to?.closed) {
      throw new ServiceError('invalid', 'errors.tasks.milestones.closed', { milestone: to.name });
    }
    await tx
      .update(task)
      .set({ milestoneId: to?.id ?? null })
      .where(eq(task.id, locked.task.id));
    const { createdAt } = firstRow(
      await tx
        .insert(taskEntry)
        .values({
          taskId: locked.task.id,
          kind: 'milestone',
          authorId: actor.id,
          milestoneId: to?.id ?? null,
          fromMilestoneId: current,
          createdAt: TASK_CHANGE_MOMENT,
        })
        .returning({ createdAt: taskEntry.createdAt }),
      'the milestone entry',
    );
    await tx.update(task).set({ lastActivityAt: createdAt }).where(eq(task.id, locked.task.id));
    return { changed: true };
  });
}
