/**
 * @file A task's labels (decision 0088): whoever works on the project
 * (`project:work`, `mayChangeMilestoneAndLabels`) puts its project's labels
 * on a task and takes them off ({@link changeTaskLabels}), at most
 * `MAX_LABELS_PER_TASK` on a task. An archived label isn't put on a task any
 * more, and the tasks that have it keep it until it's taken off. Every
 * reader of the task sees its labels.
 *
 * The labels are the projects module's: this file reads them only through
 * its API (`findProjectLabels`, `labelsByIds`), and owns only `task_label`
 * and the `labels` entries of a task's history. A change reads the labels
 * while `changeTask` holds the project's row `FOR SHARE`, so archiving one,
 * which takes that row `FOR NO KEY UPDATE`, takes turns with putting it on
 * a task, and counts the task's labels under the task's lock.
 */
import { and, eq, exists, inArray, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseOrTransaction } from '@/db';
import { task, taskEntry, taskLabel } from '@/db/schema';
import { MAX_LABEL_FILTER, MAX_LABELS_PER_TASK, MAX_PROJECT_LABELS } from '@/lib/input-rules';
import { isLabelKey, LABEL_KEY_MAX_LENGTH, type LabelTone } from '@/lib/projects';
import type { TaskLabelChange } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { byNameThenKey } from '../person-keys';
import { findProjectLabels, type LabelSummary, labelsByIds } from '../projects';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';

/**
 * The labels a change puts on a task or takes off: their keys, at most as
 * many as a project has in use, more than a dialog ever sends.
 */
const labelKeysSchema = z.array(z.string().max(LABEL_KEY_MAX_LENGTH)).max(MAX_PROJECT_LABELS);

/** A label as a task's readers see it: its page, its history and the lists. */
export interface TaskLabelView {
  /** Its key in the project, which the page sends back to change it, or to filter by it. */
  key: string;
  /** Its name. */
  name: string;
  /** The tone it's shown in. */
  tone: LabelTone;
  /** Whether it's archived: it isn't put on tasks any more, and those that have it keep it. */
  archived: boolean;
}

/** What a change of a task's labels did. */
export interface TaskLabelsChangeResult {
  /** How many labels were put on it. */
  added: number;
  /** How many were taken off. */
  removed: number;
}

/**
 * What a task's readers see of a label.
 *
 * @param found - The label, as the projects module reads it.
 * @returns The view.
 */
export function labelView(found: LabelSummary): TaskLabelView {
  return { key: found.key, name: found.name, tone: found.tone, archived: found.archived };
}

/**
 * A label a task's rows or its history name, as its readers see it: only
 * one of the task's own project, whatever a row says.
 *
 * @param labels - The labels read (`labelsByIds`).
 * @param projectId - The task's project.
 * @param id - The label's ID, or `null`.
 * @returns The label, or `null` for none.
 */
export function labelOfProject(
  labels: ReadonlyMap<string, LabelSummary>,
  projectId: string,
  id: string | null,
): TaskLabelView | null {
  const found = id === null ? undefined : labels.get(id);
  return found?.projectId === projectId ? labelView(found) : null;
}

/**
 * Reads the IDs of the labels on tasks, as `task_label` holds them.
 *
 * @param db - Database client, or a transaction.
 * @param taskIds - The tasks.
 * @returns Each task's label IDs by its ID; a task without labels is left out.
 */
export async function labelIdsOnTasks(
  db: DatabaseOrTransaction,
  taskIds: readonly string[],
): Promise<Map<string, string[]>> {
  const ids = [...new Set(taskIds)];
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ taskId: taskLabel.taskId, labelId: taskLabel.labelId })
    .from(taskLabel)
    .where(inArray(taskLabel.taskId, ids));
  const byTask = new Map<string, string[]>();
  rows.forEach(({ taskId, labelId }) => {
    byTask.set(taskId, [...(byTask.get(taskId) ?? []), labelId]);
  });
  return byTask;
}

/**
 * Reads the labels on tasks for a list (a project's Tasks table, its board,
 * My tasks) or a task's page: only their own project's, each task's by name.
 *
 * @param db - Database client.
 * @param tasks - The tasks, each with its project.
 * @returns Each task's labels by its ID; a task without labels is left out.
 */
export async function labelsOnTasks(
  db: DatabaseOrTransaction,
  tasks: readonly { id: string; projectId: string }[],
): Promise<Map<string, TaskLabelView[]>> {
  const onTasks = await labelIdsOnTasks(
    db,
    tasks.map(({ id }) => id),
  );
  const labels = await labelsByIds(db, [...onTasks.values()].flat());
  return new Map(
    tasks.flatMap(({ id, projectId }) => {
      const shown = (onTasks.get(id) ?? [])
        .flatMap((labelId) => labelOfProject(labels, projectId, labelId) ?? [])
        .sort(byNameThenKey);
      return shown.length === 0 ? [] : [[id, shown] as const];
    }),
  );
}

/**
 * The condition of the Labels filter of a project's Tasks table and board:
 * the task has every label chosen, each a condition of its own. At most
 * `MAX_LABEL_FILTER` keys count, the rest (and anything that isn't a key)
 * are ignored, and a key the project has no label with narrows nothing, as
 * a request's tag filter does; an archived label still finds the tasks that
 * have it.
 *
 * @param db - Database client.
 * @param projectId - The tasks' project.
 * @param keys - The labels' keys, as the address holds them.
 * @returns The condition, or nothing for every task.
 */
export async function labelsCondition(
  db: DatabaseOrTransaction,
  projectId: string,
  keys: readonly string[] | null | undefined,
): Promise<SQL | undefined> {
  const chosen = [...new Set((keys ?? []).filter(isLabelKey))].slice(0, MAX_LABEL_FILTER);
  if (chosen.length === 0) {
    return undefined;
  }
  const found = await findProjectLabels(db, projectId, chosen);
  return and(
    ...found.map(({ id }) =>
      exists(
        db
          .select({ one: sql`1` })
          .from(taskLabel)
          .where(and(eq(taskLabel.taskId, task.id), eq(taskLabel.labelId, id))),
      ),
    ),
  );
}

/**
 * Puts labels of its project on a task and takes others off. Each label is a
 * change of its own, made while the task is locked: one on the task already
 * isn't added again, one that's off isn't taken off, and what a colleague
 * did meanwhile about any other label stays. So nothing is refused because
 * the task changed, and two people who both add a label both get what they
 * asked for. A key in both lists is added.
 *
 * A label to add must be one of the task's project's
 * (`errors.tasks.labels.unknown`, one answer for a key of another project,
 * one no label has and anything that isn't a key) and not be archived
 * (`errors.tasks.labels.archived`), both read while `changeTask` holds the
 * project's row; a task that has an archived label keeps it, and it can be
 * taken off. A key to take off that names no label on the task changes
 * nothing. A task holds at most `MAX_LABELS_PER_TASK` labels, counted under
 * its lock (`errors.tasks.labels.full`).
 *
 * Every label put on or taken off is a `labels` entry in the history, and
 * the task's last activity moves.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.add - The keys of the labels to put on it.
 * @param input.remove - The keys of the labels to take off.
 * @returns How many labels were put on and taken off.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, for a label to add that isn't the project's (`errors.tasks.labels.unknown`) or that's
 *   archived (`errors.tasks.labels.archived`), or when the task would hold too many
 *   (`errors.tasks.labels.full`), `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When a list holds something too long to be a key, or too many.
 */
export async function changeTaskLabels(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; add: readonly string[]; remove: readonly string[] },
): Promise<TaskLabelsChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const add = [...new Set(labelKeysSchema.parse(input.add))];
  const remove = [...new Set(labelKeysSchema.parse(input.remove))].filter(
    (key) => !add.includes(key),
  );
  await assertTaskChangeLimit(ctx, actor);

  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    // As they are while the project's row is held: archiving one takes turns with this.
    const named = await findProjectLabels(tx, locked.project.id, [...add, ...remove]);
    const byKey = new Map(named.map((found) => [found.key, found]));
    const toAdd = add.map((key) => byKey.get(key));
    if (!toAdd.every((found) => found !== undefined)) {
      throw new ServiceError('invalid', 'errors.tasks.labels.unknown');
    }
    const onIt = new Set((await labelIdsOnTasks(tx, [locked.task.id])).get(locked.task.id));
    const adding = toAdd.filter((found) => !onIt.has(found.id));
    const archived = adding.find((found) => found.archived);
    if (archived) {
      throw new ServiceError('invalid', 'errors.tasks.labels.archived', { label: archived.name });
    }
    // A key no label of the project has is on no task: there's nothing to take off.
    const removing = remove.flatMap((key) => {
      const found = byKey.get(key);
      return found && onIt.has(found.id) ? [found] : [];
    });
    if (adding.length === 0 && removing.length === 0) {
      return { added: 0, removed: 0 };
    }
    if (adding.length > 0 && onIt.size + adding.length - removing.length > MAX_LABELS_PER_TASK) {
      throw new ServiceError('invalid', 'errors.tasks.labels.full', {
        maximum: MAX_LABELS_PER_TASK,
      });
    }
    if (adding.length > 0) {
      await tx.insert(taskLabel).values(
        adding.map(({ id }) => ({
          taskId: locked.task.id,
          labelId: id,
          addedAt: TASK_CHANGE_MOMENT,
        })),
      );
    }
    if (removing.length > 0) {
      await tx.delete(taskLabel).where(
        and(
          eq(taskLabel.taskId, locked.task.id),
          inArray(
            taskLabel.labelId,
            removing.map(({ id }) => id),
          ),
        ),
      );
    }
    /**
     * The history entry of one label put on or taken off.
     *
     * @param labelId - The label.
     * @param change - Whether it was put on or taken off.
     * @returns The entry's values.
     */
    const entry = (labelId: string, change: TaskLabelChange) => ({
      taskId: locked.task.id,
      kind: 'labels' as const,
      authorId: actor.id,
      labelId,
      toValue: change,
      createdAt: TASK_CHANGE_MOMENT,
    });
    const stored = await tx
      .insert(taskEntry)
      .values([
        ...adding.map(({ id }) => entry(id, 'added')),
        ...removing.map(({ id }) => entry(id, 'removed')),
      ])
      .returning({ createdAt: taskEntry.createdAt });
    const latest = Math.max(...stored.map(({ createdAt }) => createdAt.getTime()));
    await tx
      .update(task)
      .set({ lastActivityAt: new Date(latest) })
      .where(eq(task.id, locked.task.id));
    return { added: adding.length, removed: removing.length };
  });
}
