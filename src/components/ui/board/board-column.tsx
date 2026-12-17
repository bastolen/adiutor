'use client';

/**
 * @file A column of a board (the requests', a project's): one lane, or the
 * two halves of a grouped column (the requests' Waiting and Closed, a
 * project's Closed), each half a lane of its own. A lane is a group with a
 * heading with its name and how many cards it has, its cards (a list that
 * says when it shows fewer than the lane holds), and a link to all of them
 * in the list when it holds more than it shows; while a card is dragged, it
 * says whether the card can go there. Its text comes from `common.board`,
 * and what names the board's cards from the board ({@link BoardWords}).
 */
import { Ban, ChevronDown, MoveDown } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useId, useRef } from 'react';

import cn from '@/lib/cn';

import { focusRing } from '../styles';
import type { BoardDrag } from './board-drag';

/**
 * What a lane is while a card is dragged: the one it's in (`origin`), one it
 * may go to (`allowed`, or `target` while the pointer is over it), or one it
 * can't go to (`refused`).
 */
export type LaneDropState = 'origin' | 'allowed' | 'target' | 'refused';

/**
 * The words of a board that name its cards ("12 requests", "12 tasks"), or
 * that depend on its lanes, which the board gives its columns.
 */
export interface BoardWords<Status extends string> {
  /**
   * A lane's or column's heading for screen readers, with its count ("In
   * progress, 12 requests").
   *
   * @param lane - Its name.
   * @param count - How many cards it has.
   */
  laneHeading: (lane: string, count: number) => string;
  /** What a lane without cards says ("No requests"). */
  emptyLane: string;
  /**
   * The name of a lane's link to all its cards in the list ("See all 132
   * requests in Done").
   *
   * @param lane - Its name.
   * @param count - How many cards it has.
   */
  seeAllLabel: (lane: string, count: number) => string;
  /**
   * What letting a dragged card go over a lane does ("Let go to mark it as
   * done").
   *
   * @param status - The lane.
   */
  dropHere: (status: Status) => string;
}

/** A lane as its column shows it: a whole column's, or a half of a grouped one. */
export interface ColumnLane<Status extends string> {
  /** Its status. */
  status: Status;
  /** Its name, as its heading says it. */
  name: string;
  /** How many cards have its status, also those it doesn't show. */
  total: number;
  /** How many cards it shows. */
  shown: number;
  /** Whether it shows its latest cards (a closed lane), not the first in the list's sort. */
  latest: boolean;
  /** The list of all its cards, with the board's filters. */
  seeAllHref: string;
  /** What it is while a card is dragged; nothing while none is. */
  drop?: LaneDropState;
  /** Its cards (`BoardCard`s). */
  cards: ReactNode;
}

/**
 * The classes of a lane while a card is dragged: a border in the highlight
 * colour where the card may go (and a ring under the pointer), a dashed one
 * and the not-allowed cursor where it can't.
 *
 * @param drop - What the lane is while a card is dragged.
 */
function dropClasses(drop: LaneDropState | undefined): string {
  return cn(
    'transition-[border-color,box-shadow]',
    (!drop || drop === 'origin') && 'border-border',
    (drop === 'allowed' || drop === 'target') && 'border-highlight',
    // Inside its border: the lanes' row would cut off a ring drawn outside it.
    drop === 'target' && 'ring-2 ring-ring ring-inset',
    drop === 'refused' && 'cursor-not-allowed border-dashed border-border-strong',
  );
}

/**
 * Makes a lane take the cards that may go to it, while the board's drag and
 * drop is loaded.
 *
 * @param drag - The board's drag and drop, or `null`.
 * @param status - The lane's status; `null` for a column of halves, which takes no cards itself.
 * @returns The ref for the lane's element.
 */
function useLaneDrop(drag: BoardDrag | null, status: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!drag || !element || !status) {
      return undefined;
    }
    return drag.lane({ element, lane: status });
  }, [drag, status]);
  return ref;
}

/**
 * How many cards a lane or column has, as a small round count, written
 * in the reader's language ("1,234", "1.234") like the number in the
 * sentence next to it, which screen readers hear instead (a heading's, or a
 * button's in the row that jumps to a column).
 *
 * @param props - Component props.
 * @param props.total - The count.
 */
export function LaneCount({ total }: { total: number }) {
  const t = useTranslations('common.board');
  return (
    <span
      aria-hidden="true"
      className="inline-flex min-w-6 items-center justify-center rounded-full border border-border bg-surface px-1.5 text-xs font-medium text-muted-foreground tabular-nums dark:bg-raised"
    >
      {t('laneCount', { count: total })}
    </span>
  );
}

/**
 * What a lane says while a card is dragged: "Can't move here" where it can't
 * go, and under the pointer where it may, what letting go does ("Let go to
 * mark it as done", "Let go to cancel it", "Let go to move it here").
 *
 * @param props - Component props.
 * @param props.drop - What the lane is while a card is dragged.
 * @param props.status - The lane's status.
 * @param props.words - The board's words, for what letting go does.
 * @returns The line, or nothing.
 */
function DropNote<Status extends string>({
  drop,
  status,
  words,
}: {
  drop: LaneDropState | undefined;
  status: Status;
  words: BoardWords<Status>;
}) {
  const t = useTranslations('common.board');
  if (drop === 'refused') {
    return (
      <p className="flex items-center gap-1.5 rounded-md border border-dashed border-border-strong px-2 py-1.5 text-sm font-medium text-foreground">
        <Ban aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {t('cantMoveHere')}
      </p>
    );
  }
  if (drop === 'target') {
    return (
      <p className="flex items-center gap-1.5 rounded-md border border-highlight px-2 py-1.5 text-sm font-medium text-foreground">
        <MoveDown aria-hidden="true" className="size-4 shrink-0 text-highlight" />
        {words.dropHere(status)}
      </p>
    );
  }
  return null;
}

/**
 * A lane's cards, or that it has none, and "See all 132" when it holds more
 * than it shows: a link to the list of them with the board's filters. A
 * lane that shows fewer cards than it holds says so in its list's name, which
 * screen readers say with the list ("First 25 of 80" for an open lane in the
 * list's sort, "Latest 5 of 132" for a closed one), so the heading's count and
 * the cards they hear don't seem to disagree.
 *
 * @param props - Component props.
 * @param props.lane - The lane.
 * @param props.words - The board's words, for an empty lane and See all's name.
 */
function LaneCards<Status extends string>({
  lane,
  words,
}: {
  lane: ColumnLane<Status>;
  words: BoardWords<Status>;
}) {
  const t = useTranslations('common.board');
  const partial = lane.total > lane.shown;
  return (
    <>
      {lane.shown === 0 ? (
        <p className="px-2 py-6 text-center text-sm text-muted-foreground">{words.emptyLane}</p>
      ) : (
        <ul
          aria-label={
            partial
              ? t('shownCards', {
                  order: lane.latest ? 'latest' : 'first',
                  shown: lane.shown,
                  total: lane.total,
                })
              : undefined
          }
          className="flex flex-col gap-2"
        >
          {lane.cards}
        </ul>
      )}
      {partial && (
        <Link
          href={lane.seeAllHref}
          className={cn(
            'inline-flex min-h-8 items-center justify-center rounded-md px-2 text-sm font-medium text-highlight hover:bg-surface hover:underline hover:underline-offset-4 dark:hover:bg-raised',
            focusRing,
          )}
        >
          <span aria-hidden="true">{t('seeAll', { count: lane.total })}</span>
          <span className="sr-only">{words.seeAllLabel(lane.name, lane.total)}</span>
        </Link>
      )}
    </>
  );
}

/**
 * A half of a grouped column (Done above Cancelled): a lane of its own, a
 * group named by its heading ("Done, 2 requests" to screen readers), which
 * takes the cards that may go to it and can take focus from script, like a
 * whole lane's.
 *
 * @param props - Component props.
 * @param props.lane - The lane.
 * @param props.drag - The board's drag and drop, once loaded.
 * @param props.words - The board's words.
 */
function LaneHalf<Status extends string>({
  lane,
  drag,
  words,
}: {
  lane: ColumnLane<Status>;
  drag: BoardDrag | null;
  words: BoardWords<Status>;
}) {
  const headingId = useId();
  const ref = useLaneDrop(drag, lane.status);
  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={headingId}
      // Where `restoreFocusIfLost` finds the heading, and the board finds the lane.
      data-card=""
      data-lane={lane.status}
      className={cn('flex flex-col gap-2 rounded-lg border p-2', dropClasses(lane.drop))}
    >
      <h3
        id={headingId}
        // Focusable from script only: when a moved card isn't on the board anymore.
        tabIndex={-1}
        data-card-heading=""
        className={cn(
          'flex min-h-7 items-center gap-2 rounded-md px-1 text-sm font-medium text-foreground',
          focusRing,
        )}
      >
        <span aria-hidden="true" className="min-w-0 flex-1 wrap-anywhere">
          {lane.name}
        </span>
        <LaneCount total={lane.total} />
        <span className="sr-only">{words.laneHeading(lane.name, lane.total)}</span>
      </h3>
      <DropNote drop={lane.drop} status={lane.status} words={words} />
      <LaneCards lane={lane} words={words} />
    </div>
  );
}

/**
 * Props for {@link BoardColumn}.
 */
interface BoardColumnProps<Status extends string> {
  /** The column: its lane's status, or the key of a grouped one (`closed`). */
  column: string;
  /** Its name: its lane's, or the grouped column's ("Closed"). */
  name: string;
  /** Its lanes: one, or its two halves, the upper first. */
  lanes: ColumnLane<Status>[];
  /** Whether its cards are folded away, below tablet width. */
  collapsed: boolean;
  /** Folds its cards away or shows them again, below tablet width. */
  onToggle: () => void;
  /** The board's drag and drop, once it's loaded (from tablet width), to take cards with. */
  drag?: BoardDrag | null;
  /** The board's words. */
  words: BoardWords<Status>;
}

/**
 * A column of a board: a group named by its heading, which says its
 * name and how many cards it has ("In progress, 12 requests", "Closed, 9
 * tasks" to screen readers). It's a group, not a section: a named section
 * is a landmark, and the columns and their halves would make about nine of
 * them, crowding the page's landmarks; the headings stay for moving through
 * the board by heading. From tablet width it sits in the board's
 * row, at least 14rem wide (the requests' five fit side by side on a wide
 * screen, a project's four from 1280px); below that the columns are stacked, and the
 * heading is a button that folds the column away and back (`aria-expanded`),
 * both halves of a grouped column together. The heading can take focus from
 * script (`data-card-heading`), where focus goes when a moved card isn't on
 * the board anymore (`restoreFocusIfLost`).
 *
 * A column of one lane is that lane: it takes the cards that may go to it.
 * A grouped column holds two halves, each a lane with its own heading,
 * count, cards, "See all" and empty text (`LaneHalf`), and each takes cards
 * on its own: a card dropped on Done's half is marked as done, one dropped
 * on Cancelled's is cancelled (and the requests' Waiting for approval never
 * takes one).
 *
 * While a card is dragged (from tablet width), a lane it may go to has a
 * border in the highlight colour, and a ring and what letting go does while
 * the pointer is over it; a lane it can't go to has a dashed border, the
 * not-allowed cursor and says "Can't move here", so its colour is never the
 * only sign.
 */
export default function BoardColumn<Status extends string>({
  column,
  name,
  lanes,
  collapsed,
  onToggle,
  drag = null,
  words,
}: BoardColumnProps<Status>) {
  const headingId = useId();
  const cardsId = useId();
  const [only] = lanes.length === 1 ? lanes : [];
  const ref = useLaneDrop(drag, only?.status ?? null);
  const total = lanes.reduce((sum, lane) => sum + lane.total, 0);
  const heading = words.laneHeading(name, total);

  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={headingId}
      // Where `restoreFocusIfLost` finds the heading, and the board finds the lane and column.
      data-card=""
      data-lane={only?.status}
      data-column={column}
      // A step back from the cards in both modes: `muted` behind white cards, `surface` behind
      // `raised` ones in dark mode, where `surface` is the darker of the two.
      className={cn(
        'flex flex-col gap-3 rounded-xl border bg-muted p-2 md:min-w-56 md:flex-1 dark:bg-surface',
        dropClasses(only?.drop),
      )}
    >
      <h2
        id={headingId}
        // Focusable from script only: when a moved card isn't on the board anymore.
        tabIndex={-1}
        data-card-heading=""
        className={cn('rounded-md text-sm font-semibold text-foreground', focusRing)}
      >
        {/* Below tablet width the heading folds the column; from tablet width it's only text. */}
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={cardsId}
          onClick={onToggle}
          className={cn(
            'flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-surface md:hidden dark:hover:bg-raised',
            focusRing,
          )}
        >
          <span aria-hidden="true" className="min-w-0 flex-1 wrap-anywhere">
            {name}
          </span>
          <LaneCount total={total} />
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform',
              collapsed && '-rotate-90',
            )}
          />
          <span className="sr-only">{heading}</span>
        </button>
        <span className="hidden min-h-8 items-center gap-2 px-1 md:flex">
          <span aria-hidden="true" className="min-w-0 flex-1 wrap-anywhere">
            {name}
          </span>
          <LaneCount total={total} />
          <span className="sr-only">{heading}</span>
        </span>
      </h2>
      {only && <DropNote drop={only.drop} status={only.status} words={words} />}
      <div id={cardsId} className={cn('flex flex-col gap-2', collapsed && 'max-md:hidden')}>
        {only ? (
          <LaneCards lane={only} words={words} />
        ) : (
          lanes.map((lane) => <LaneHalf key={lane.status} lane={lane} drag={drag} words={words} />)
        )}
      </div>
    </div>
  );
}
