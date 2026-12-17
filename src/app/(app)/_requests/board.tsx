/**
 * @file The browser part of the board of requests: the shared board
 * (`src/components/ui/board/`) with the requests' own rules and words. Its
 * columns are Open, To do, In progress, and Waiting and Closed with two
 * halves each; a refused drop says why in the requests' words
 * (`moveRefusal`), Done and Cancelled ask first, as the request page's
 * Cancel does, and a move is saved with `moveRequestAction`. Its text comes
 * from `requests.board` and `requests.controls`, which the board's page
 * passes through `ClientMessages`, and `common.board`.
 */
'use client';

import { useTranslations } from 'next-intl';

import CardBoard, {
  type BoardCardView as SharedCardView,
  type BoardQuestion,
  type BoardWords,
} from '@/components/ui/board/board';
import {
  type BoardLaneState,
  CLOSED_REQUEST_STATUSES,
  GROUPED_LANES,
  moveRefusal,
  type RequestAudience,
  type RequestStatus,
} from '@/lib/requests';

import { moveRequestAction } from './board-actions';

/** A card of the board of requests: a board's card, with what the requests' rules need. */
export interface BoardCardView extends SharedCardView<RequestStatus> {
  /** The request's number, which a move names. */
  number: number;
  /** How the reader takes part in its company, for why a drop is refused (`moveRefusal`). */
  audience: RequestAudience;
  /** Whether it's an internal request, which never waits for a company (`moveRefusal`). */
  internal: boolean;
}

/**
 * Props for {@link Board}.
 */
interface BoardProps {
  /** The lanes as the server has them, in order. */
  lanes: BoardLaneState<BoardCardView>[];
  /** Each lane's name, in the words of the reader's strongest part. */
  names: Readonly<Record<RequestStatus, string>>;
  /** Each lane's link to the list of all its requests, with the board's filters. */
  seeAll: Readonly<Record<RequestStatus, string>>;
  /** The name the staff are shown with, for a drop on a lane only they move cards to. */
  staffName: string;
}

/**
 * The board of requests: five columns (Waiting holds Waiting for the
 * company above Waiting for approval, Closed holds Done above Cancelled),
 * Done and Cancelled showing their latest cards. A drop on a lane the card
 * can't go to says why (`moveRefusal`: the reader only reads, Waiting for
 * approval comes with a solution, an internal request has no company to
 * wait for, a solution is approved on the request, only the staff set that
 * status, or not from here). A move to Done or Cancelled asks first, in the
 * words of the request page's Cancel, since it emails everyone on the
 * request. A move names the lane it started from (`moveRequestAction`).
 *
 * @returns The shared board (`CardBoard`).
 */
export default function Board({ lanes, names, seeAll, staffName }: BoardProps) {
  const t = useTranslations('requests.board');
  const tControls = useTranslations('requests.controls');

  const words: BoardWords<RequestStatus> = {
    /**
     * A lane's heading for screen readers ("In progress, 12 requests").
     *
     * @param lane - Its name.
     * @param count - How many requests it has.
     * @returns The heading.
     */
    laneHeading: (lane, count) => t('laneHeading', { lane, count }),
    emptyLane: t('emptyLane'),
    /**
     * The name of a lane's link to the list ("See all 132 requests in Done").
     *
     * @param lane - Its name.
     * @param count - How many requests it has.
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
   * Why a request's card can't go to a lane, in the requests' words.
   *
   * @param card - The card.
   * @param to - The lane.
   * @returns The sentence, or `null` when it may go there or stays where it is.
   */
  const refusal = (card: BoardCardView, to: RequestStatus) => {
    const reason = moveRefusal(card, to);
    return reason && t('refused', { reason, reference: card.reference, staff: staffName });
  };

  /**
   * What a move to Done or Cancelled asks first, like the request page's
   * Cancel: a move emails everyone on the request.
   *
   * @param card - The card.
   * @param to - The lane.
   * @returns The question, or `null` for a move made at once.
   */
  const ask = (card: BoardCardView, to: RequestStatus): BoardQuestion | null => {
    if (to === 'done') {
      return {
        title: t('confirmTitle', { to, reference: card.reference }),
        description: t('doneDescription'),
        confirmLabel: tControls('markDone'),
      };
    }
    if (to === 'cancelled') {
      return {
        title: t('confirmTitle', { to, reference: card.reference }),
        description: tControls('cancelDescription'),
        confirmLabel: tControls('cancel'),
        // "Cancel" next to "Cancel request" would say nothing.
        cancelLabel: tControls('keep'),
      };
    }
    return null;
  };

  return (
    <CardBoard
      lanes={lanes}
      names={names}
      seeAll={seeAll}
      groups={GROUPED_LANES}
      groupNames={{
        waiting: t('column', { column: 'waiting' }),
        closed: t('column', { column: 'closed' }),
      }}
      latest={CLOSED_REQUEST_STATUSES}
      words={words}
      refusal={refusal}
      ask={ask}
      onMove={(card, to) =>
        moveRequestAction({ request: card.number, status: to, from: card.status })
      }
    />
  );
}
