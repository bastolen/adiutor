/**
 * @file The browser part of a project's board (decision 0088): the shared
 * board (`src/components/ui/board/`) with the tasks' own rules and words.
 * Its columns are To do, In progress, In review, and Closed with Done above
 * Cancelled; a refused drop says the reader only reads (`taskMoveRefusal`:
 * any status may follow any other for whoever works on the project), nothing
 * asks first (a task's status select saves on pick too), and a move is
 * saved with `moveTaskAction`. Its text comes from `tasks.board`, which the
 * board's page passes through `ClientMessages`, and `common.board`.
 */
'use client';

import { useTranslations } from 'next-intl';

import CardBoard, { type BoardCardView, type BoardWords } from '@/components/ui/board/board';
import type { BoardLaneState } from '@/lib/board';
import {
  CLOSED_TASK_STATUSES,
  TASK_GROUPED_LANES,
  taskMoveRefusal,
  type TaskStatus,
} from '@/lib/tasks';

import { moveTaskAction } from './board-actions';

/** A card of a project's board: a board's card, whose ID is the task's reference. */
export type TaskBoardCardView = BoardCardView<TaskStatus>;

/**
 * Props for {@link TaskBoard}.
 */
interface TaskBoardProps {
  /** The lanes as the server has them, in order. */
  lanes: BoardLaneState<TaskStatus, TaskBoardCardView>[];
  /** Each lane's name. */
  names: Readonly<Record<TaskStatus, string>>;
  /** Each lane's link to the Tasks table of all its tasks, with the board's filters. */
  seeAll: Readonly<Record<TaskStatus, string>>;
}

/**
 * A project's board: four columns (Closed holds Done above Cancelled), Done
 * and Cancelled showing their latest cards. A drop on a lane says only why
 * it's refused (`taskMoveRefusal`: the reader only reads), and a move names
 * the lane it started from (`moveTaskAction`), so a move from a board
 * that's out of date is refused.
 *
 * @returns The shared board (`CardBoard`).
 */
export default function TaskBoard({ lanes, names, seeAll }: TaskBoardProps) {
  const t = useTranslations('tasks.board');

  const words: BoardWords<TaskStatus> = {
    /**
     * A lane's heading for screen readers ("In review, 3 tasks").
     *
     * @param lane - Its name.
     * @param count - How many tasks it has.
     * @returns The heading.
     */
    laneHeading: (lane, count) => t('laneHeading', { lane, count }),
    emptyLane: t('emptyLane'),
    /**
     * The name of a lane's link to the Tasks table ("See all 12 tasks in Done").
     *
     * @param lane - Its name.
     * @param count - How many tasks it has.
     * @returns The name.
     */
    seeAllLabel: (lane, count) => t('seeAllLabel', { lane, count }),
    /**
     * What letting a card go over a lane does ("Let go to mark it as done").
     *
     * @param status - The lane.
     * @returns The line.
     */
    dropHere: (status) => t('dropHere', { status }),
  };

  /**
   * Why a task's card can't go to a lane: the reader only reads.
   *
   * @param card - The card.
   * @param to - The lane.
   * @returns The sentence, or `null` when it may go there or stays where it is.
   */
  const refusal = (card: TaskBoardCardView, to: TaskStatus) =>
    taskMoveRefusal(card, to) && t('refused', { reference: card.reference });

  return (
    <CardBoard
      lanes={lanes}
      names={names}
      seeAll={seeAll}
      groups={TASK_GROUPED_LANES}
      groupNames={{ closed: t('closedColumn') }}
      latest={CLOSED_TASK_STATUSES}
      words={words}
      refusal={refusal}
      onMove={(card, to) => moveTaskAction({ task: card.reference, status: to, from: card.status })}
    />
  );
}
