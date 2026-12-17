/**
 * @file A project's board's server action: moving a card to another lane,
 * which changes its task's status (`changeTaskStatus`). The service checks
 * who may make the move (whoever works on the project, never while signed in
 * as someone); this reads what the browser sent, refreshes the board and
 * words the confirmation in the reader's language (`tasks.board`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import { formatTaskNumber, parseTaskReference } from '@/lib/tasks';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { notFoundError } from '@/server/errors';
import { changeTaskStatus } from '@/server/tasks';

import refreshOnConflict from '../refresh-on-conflict';

/** What the board sends to move a card: which task, to which lane, and from which. */
export interface MoveTask {
  /** The task's reference, e.g. `WEB-12`. */
  task: string;
  /** The status of the lane it moves to. */
  status: string;
  /** The status of the lane the board showed it in. */
  from: string;
}

/**
 * Reads a move from what the browser sent, which may be anything.
 *
 * @param input - What the browser sent.
 * @returns The move, its task's reference as people see it, or `null` when it isn't one (the
 *   service checks the task and the statuses).
 */
function moveOf(input: unknown): MoveTask | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }
  const { task, status, from } = input as Record<string, unknown>;
  const reference = typeof task === 'string' ? parseTaskReference(task) : null;
  if (reference === null || typeof status !== 'string' || typeof from !== 'string') {
    return null;
  }
  return { task: formatTaskNumber(reference.key, reference.number), status, from };
}

/**
 * Moves a card to another lane: gives its task the lane's status, from the
 * status the board showed (`from`), so a move from a board that's out of
 * date is refused rather than overwriting a colleague's change. Either way
 * the board is refreshed: after a refusal because the task changed
 * meanwhile, it then shows the card where it is now.
 *
 * @param input - The move ({@link MoveTask}); anything else is a task that isn't found.
 * @returns A confirmation that names the task and its new lane ("WEB-12 moved to In review."),
 *   or why it was refused.
 */
export async function moveTaskAction(input: MoveTask): Promise<ActionResult> {
  return runAction(async () => {
    const move = moveOf(input);
    if (move === null) {
      throw notFoundError();
    }
    const actor = await getActor();
    await refreshOnConflict(
      changeTaskStatus(appContext, actor, { task: move.task, from: move.from, to: move.status }),
    );
    refresh();
    const t = await getTranslations('tasks.board');
    return { ok: true, message: t('moved', { reference: move.task, status: move.status }) };
  });
}
