/**
 * @file A board of cards (decision 0037): the board of requests, and a
 * project's board of tasks. Its lanes sit in a row that scrolls sideways
 * (stacked below tablet width), with a row of buttons that jumps to a column
 * while it does (`board-lane-jump.tsx`), and cards move between them with
 * each card's Move menu or, from tablet width, by dragging them
 * (`board-drag.ts`, loaded with `import()`), which places the card in its
 * new lane at once and puts it where the server says once the move is
 * saved. What a status is, who may move what, why a drop is refused, which
 * moves ask first and how a move is saved are each board's own, given as
 * props by its thin layer (`_requests/board.tsx`, `_tasks/task-board.tsx`).
 * Its text comes from `common.board`, and what names the board's cards from
 * that layer ({@link BoardWords}).
 */
'use client';

import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from 'react';

import type { ActionResult } from '@/lib/action-result';
import {
  boardColumnOf,
  boardColumns,
  type BoardGroups,
  type BoardLaneState,
  placeMovedCard,
} from '@/lib/board';
import cn from '@/lib/cn';

import Alert from '../alert';
import ConfirmDialog from '../confirm-dialog';
import restoreFocusIfLost, { focusIsLost, isShown } from '../focus-fallback';
import { focusRing } from '../styles';
import { useToast } from '../toast';
import { useTransientState } from '../use-transient-state';
import BoardCard, { type BoardCardView } from './board-card';
import BoardColumn, { type BoardWords, type LaneDropState } from './board-column';
import type { BoardDrag, CardDrop, DraggedCard } from './board-drag';
import BoardLaneJump from './board-lane-jump';

export type { BoardCardView } from './board-card';
export type { BoardWords } from './board-column';

/**
 * From tablet width (Tailwind's `md`, 48rem), where the lanes sit side by
 * side and cards can be dragged; below it the Move menu is the only way.
 */
const TABLET_UP = '(min-width: 48rem)';

/** What a move asks before it's made, in the words of the board's own controls. */
export interface BoardQuestion {
  /** The question ("Mark AD-142 as done?"). */
  title: string;
  /** What happens when it's answered yes. */
  description: string;
  /** The button that makes the move. */
  confirmLabel: string;
  /** The button that doesn't; the dialog's own "Cancel" when left out. */
  cancelLabel?: string;
}

/** A card being dragged, and the lane under the pointer. */
interface DragState<Status extends string, Card extends BoardCardView<Status>> {
  /** The card. */
  card: Card;
  /** The lane under the pointer; `null` between lanes. */
  over: Status | null;
}

/** A move that asks first, with its question. */
interface AskedMove<Status extends string, Card extends BoardCardView<Status>> {
  /** The card. */
  card: Card;
  /** The lane. */
  to: Status;
  /** What it asks. */
  question: BoardQuestion;
}

/** What the board shows: its lanes, and the cards being moved (busy until the server answers). */
interface ShownBoard<Status extends string, Card extends BoardCardView<Status>> {
  /** The lanes, with every move under way already made. */
  lanes: BoardLaneState<Status, Card>[];
  /** The IDs of the cards being moved. */
  moving: readonly string[];
}

/**
 * Finds a card's Move button on the board, wherever its lane is shown.
 *
 * @param root - The board.
 * @param id - The card's ID.
 * @returns The button, or `null` when the card isn't on the board (or its lane is folded away).
 */
function moveButtonOf(root: HTMLElement | null, id: string): HTMLElement | null {
  return (
    Array.from(root?.querySelectorAll<HTMLElement>('[data-board-card]') ?? []).find(
      (button) => button.dataset.boardCard === id && isShown(button),
    ) ?? null
  );
}

/**
 * Finds a lane on the board.
 *
 * @param root - The board.
 * @param status - The lane's status.
 * @returns The lane's group, or `null`.
 */
function laneOf(root: HTMLElement | null, status: string): HTMLElement | null {
  return (
    Array.from(root?.querySelectorAll<HTMLElement>('[data-lane]') ?? []).find(
      (lane) => lane.dataset.lane === status,
    ) ?? null
  );
}

/**
 * Props for {@link CardBoard}.
 */
export interface BoardProps<Status extends string, Card extends BoardCardView<Status>> {
  /** The lanes as the server has them, in order. */
  lanes: BoardLaneState<Status, Card>[];
  /** Each lane's name. */
  names: Readonly<Record<Status, string>>;
  /** Each lane's link to the list of all its cards, with the board's filters. */
  seeAll: Readonly<Record<Status, string>>;
  /** The lanes that share a column, a half each, the upper half first. */
  groups: BoardGroups<Status>;
  /** The names of the grouped columns, by key ("Closed"). */
  groupNames: Readonly<Record<string, string>>;
  /** The lanes that show their latest cards rather than the first in the list's sort. */
  latest: readonly Status[];
  /** The words that name the board's cards. */
  words: BoardWords<Status>;
  /**
   * Why a card can't go to a lane, as the board says it above the lanes
   * after a drop; `null` when it can, or stays where it is.
   *
   * @param card - The card.
   * @param to - The lane it was let go over.
   */
  refusal: (card: Card, to: Status) => string | null;
  /**
   * What a move asks first (`ConfirmDialog`), or `null` for a move that's
   * made at once.
   *
   * @param card - The card.
   * @param to - The lane.
   */
  ask?: (card: Card, to: Status) => BoardQuestion | null;
  /**
   * Saves a move: the board's server action, which names the lane the card
   * was in, so a move from a board that's out of date is refused.
   *
   * @param card - The card, in the lane the board showed it in.
   * @param to - The lane it goes to.
   * @returns The outcome: a message for the toast, or why it was refused.
   */
  onMove: (card: Card, to: Status) => Promise<ActionResult>;
}

/**
 * The lanes, each with its cards, and what moving one takes:
 *
 * - **The row:** the columns (`boardColumns`): a lane each, or two lanes
 *   sharing one as its halves (`groups`). From tablet width they sit side
 *   by side in a box that scrolls sideways, named "Lanes", which the
 *   keyboard reaches (`tabIndex`) and scrolls with the arrow keys while it
 *   overflows, as a wide code block does; the page itself never scrolls
 *   sideways. While it overflows, a row of buttons above it jumps to a
 *   column (`BoardLaneJump`: each column's name and count, which follow the
 *   moves under way), shown by a container query on the board's width, so
 *   it's there from the first paint and nothing shifts once the page runs.
 *   Below tablet width they're stacked, and each folds away. Moves, counts
 *   and drops stay per lane (per half).
 * - **Moving:** a card's Move menu lists the lanes it may go to. A move the
 *   board's layer asks about first (`ask`) opens `ConfirmDialog`. The card
 *   moves to the top of its new lane at once (`useOptimistic` with
 *   `placeMovedCard`, counts too) and is busy there, alone, until the
 *   server answers; then the board shows the lanes as they are. Several
 *   moves may run at once. The board's live region, always on the page,
 *   says "Moving AD-142 to In progress…" meanwhile.
 * - **The outcome:** a toast says the card moved; a refusal shows above the
 *   lanes and as a toast (`Alert`'s `alsoToast`), and the card goes back,
 *   or, when someone changed it meanwhile, to where it is now. The live
 *   region is emptied first, so the outcome is announced once.
 * - **Focus:** the card's Move button is removed and added again as the card
 *   changes lanes, so focus follows it: to its Move button in the new lane
 *   (found by its `data-board-card` once the change is on screen), or, when
 *   the card isn't on the board anymore (past the lane's size), to its
 *   lane's heading (`restoreFocusIfLost`). Focus is only moved when it
 *   would otherwise be lost.
 * - **Dragging** (from tablet width, an extra for the pointer: the Move menu
 *   stays the way for the keyboard, screen readers and a single tap, WCAG
 *   2.5.7): once the page is there, `board-drag.ts` is loaded and each card
 *   the reader may move gets a grip. While a card is dragged, every lane
 *   shows whether it can go there (`LaneDropState`), and a live region
 *   says what's happening: picked up, which lane the pointer is over and
 *   whether it may go there, and where it goes ("Moving AD-142 to In
 *   progress…"), or for a drop that asks first, where it was let go while
 *   the question is open. A drop on a lane it may go to takes the menu's
 *   path; a drop on one it can't go to sends nothing and says why
 *   (`refusal`) above the lanes and as a toast; a drop on its own lane,
 *   between lanes or a drag given up leaves it where it was.
 *
 * The error, the open dialog, the folded columns, the drag and what the live
 * region last said reset when the reader leaves the page
 * (`useTransientState`), and the busy cards when the moves end; the drag and
 * drop's effects clean up then too.
 */
export default function CardBoard<Status extends string, Card extends BoardCardView<Status>>({
  lanes,
  names,
  seeAll,
  groups,
  groupNames,
  latest,
  words,
  refusal,
  ask = undefined,
  onMove,
}: BoardProps<Status, Card>) {
  const t = useTranslations('common.board');
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const saved = useMemo<ShownBoard<Status, Card>>(() => ({ lanes, moving: [] }), [lanes]);
  const [shown, showMove] = useOptimistic(
    saved,
    (current: ShownBoard<Status, Card>, move: { card: Card; to: Status }) => ({
      lanes: placeMovedCard(current.lanes, move.card.id, move.to),
      moving: [...current.moving, move.card.id],
    }),
  );
  const [error, setError] = useTransientState<string | null>(null);
  // The move that asks first, kept while its dialog closes so its words stay.
  const [asked, setAsked] = useTransientState<AskedMove<Status, Card> | null>(null);
  const [confirming, setConfirming] = useTransientState(false);
  // The columns folded away below tablet width.
  const [folded, setFolded] = useTransientState<ReadonlySet<string>>(new Set());
  // Whether the row is wider than its box, so the keyboard needs to reach it to scroll it.
  const [scrolls, setScrolls] = useState(true);
  const boardRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  // The card focus follows after a move, and the lane it went to, until the moves end.
  const following = useRef<{ id: string; lane: Status } | null>(null);
  // The drag and drop, once loaded from tablet width.
  const [dragKit, setDragKit] = useState<BoardDrag | null>(null);
  const [dragged, setDragged] = useTransientState<DragState<Status, Card> | null>(null);
  // What the live region says about a drag or a card being moved.
  const [announcement, setAnnouncement] = useTransientState('');

  /**
   * Checks whether a lane the drag and drop names is one of this board's.
   *
   * @param lane - The lane, as text.
   * @returns Whether it is.
   */
  const isLane = (lane: string | null): lane is Status =>
    lane !== null && Object.hasOwn(names, lane);

  // Loads the drag and drop once the page is there, from tablet width only; below it (and on a
  // window made narrower) there's none, and the Move menu is the way to move.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const wide = window.matchMedia(TABLET_UP);
    let cancelled = false;
    /** Loads it, or drops it, for the window's width now. */
    const update = () => {
      if (!wide.matches) {
        setDragKit(null);
        return;
      }
      import('./board-drag').then(
        ({ default: kit }) => {
          if (!cancelled && wide.matches) {
            setDragKit(kit);
          }
        },
        () => {
          // Without it the cards can't be dragged; the Move menu still moves them.
        },
      );
    };
    update();
    wide.addEventListener('change', update);
    return () => {
      cancelled = true;
      wide.removeEventListener('change', update);
    };
  }, []);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      setScrolls(row.scrollWidth > row.clientWidth);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  /**
   * Puts focus on a card's Move button when focus is lost, e.g. because the
   * button it was on went with its card to another lane.
   *
   * @param id - The card's ID.
   * @returns Whether focus is on the card's button, or wasn't lost.
   */
  const focusCard = useCallback((id: string) => {
    if (!focusIsLost()) {
      return true;
    }
    const button = moveButtonOf(boardRef.current, id);
    button?.focus();
    return button !== null;
  }, []);

  // After every change on screen while a card is followed: its button gets focus when focus was
  // lost, and once the moves have ended and the card isn't on the board, its lane's heading does.
  useLayoutEffect(() => {
    const target = following.current;
    if (!target) {
      return;
    }
    if (!focusCard(target.id) && !pending) {
      restoreFocusIfLost(laneOf(boardRef.current, target.lane));
    }
    if (!pending) {
      following.current = null;
    }
  });

  /**
   * Moves a card: places it in its new lane at once, says it's moving and
   * where in the board's live region ("Moving AD-142 to In progress…", which
   * also tells someone who dropped it where it went), saves the move from the
   * lane the board showed it in, and says how it went: a toast, or an error
   * above the lanes, after the live region has gone quiet again, so it never
   * repeats itself.
   *
   * @param card - The card.
   * @param to - The lane it goes to.
   */
  const move = (card: Card, to: Status) => {
    setError(null);
    following.current = { id: card.id, lane: to };
    // Below tablet width, a column that's folded away opens to show the card arrive.
    setFolded(
      (current) => new Set([...current].filter((key) => key !== boardColumnOf(to, groups))),
    );
    const moving = t('movingCard', { reference: card.reference, lane: names[to] });
    setAnnouncement(moving);
    startTransition(async () => {
      showMove({ card, to });
      const result = await onMove(card, to);
      // Unless it already says something newer (another move, a drag).
      setAnnouncement((current) => (current === moving ? '' : current));
      if (!result.ok) {
        setError(result.message);
      } else if (showToast && result.message) {
        showToast(result.message, { tone: 'success' });
      }
    });
  };

  /**
   * Starts a move the reader picked in a card's Move menu, or by dropping
   * it: one the board's layer asks about first opens its question.
   *
   * @param card - The card.
   * @param to - The lane.
   */
  const choose = (card: Card, to: Status) => {
    const question = ask?.(card, to) ?? null;
    if (question) {
      setAsked({ card, to, question });
      setConfirming(true);
      return;
    }
    move(card, to);
  };

  /**
   * Finds a card on the board as it's shown now.
   *
   * @param id - The card's ID.
   * @returns The card, or `undefined` when it isn't on the board.
   */
  const shownCard = (id: string) =>
    shown.lanes.flatMap(({ items }) => items).find((card) => card.id === id);

  /**
   * Whether a lane is the dragged card's own, one it may go to, or one it can't.
   *
   * @param card - The dragged card.
   * @param lane - The lane.
   * @returns `origin`, `allowed` or `refused`.
   */
  const laneFor = (card: Card, lane: Status): Exclude<LaneDropState, 'target'> => {
    if (lane === card.status) {
      return 'origin';
    }
    return card.moves.includes(lane) ? 'allowed' : 'refused';
  };

  const dragStarted = useEffectEvent((source: DraggedCard) => {
    const card = shownCard(source.id);
    if (!card) {
      return;
    }
    setError(null);
    setDragged({ card, over: card.status });
    setAnnouncement(t('dragStarted', { reference: card.reference }));
  });

  const dragMoved = useEffectEvent((lane: string | null) => {
    if (!dragged) {
      return;
    }
    const over = isLane(lane) ? lane : null;
    setDragged({ ...dragged, over });
    if (over) {
      setAnnouncement(
        t('dragOver', {
          state: laneFor(dragged.card, over),
          lane: names[over],
          reference: dragged.card.reference,
        }),
      );
    }
  });

  const dragEnded = useEffectEvent((source: DraggedCard, drop: CardDrop) => {
    setDragged(null);
    const card = shownCard(source.id);
    if (!card) {
      return;
    }
    const { reference } = card;
    const accepted = isLane(drop.accepted) ? drop.accepted : null;
    if (accepted && accepted !== card.status) {
      // A move says where it goes ("Moving AD-142 to In progress…"); a drop that asks first says
      // where it was let go while the question is open.
      if (ask?.(card, accepted)) {
        setAnnouncement(t('dropped', { reference, lane: names[accepted] }));
      }
      choose(card, accepted);
      return;
    }
    const reason = isLane(drop.under) ? refusal(card, drop.under) : null;
    if (reason) {
      // Nothing is sent: the card stays where it is, and the board says why.
      setAnnouncement('');
      setError(reason);
      return;
    }
    setAnnouncement(t('putBack', { reference }));
  });

  useEffect(() => {
    const row = rowRef.current;
    if (!dragKit || !row) {
      return undefined;
    }
    return dragKit.watch({
      row,
      events: {
        /**
         * A card was picked up.
         *
         * @param source - The card.
         */
        onStart: (source) => {
          dragStarted(source);
        },
        /**
         * The pointer is over another lane.
         *
         * @param lane - The lane, or `null` between lanes.
         */
        onOver: (lane) => {
          dragMoved(lane);
        },
        /**
         * The card was let go.
         *
         * @param source - The card.
         * @param drop - Where.
         */
        onDrop: (source, drop) => {
          dragEnded(source, drop);
        },
      },
    });
  }, [dragKit]);

  /**
   * What a lane is while a card is dragged.
   *
   * @param lane - The lane.
   * @returns Its state, or nothing while no card is dragged.
   */
  const dropOf = (lane: Status): LaneDropState | undefined => {
    if (!dragged) {
      return undefined;
    }
    const state = laneFor(dragged.card, lane);
    return state === 'allowed' && dragged.over === lane ? 'target' : state;
  };

  // The columns as the board shows them now, so the jump row's counts follow the moves under way.
  const columns = boardColumns(shown.lanes, groups).map(({ key, lanes: inColumn }) => ({
    key,
    name: groupNames[key] ?? names[key as Status],
    lanes: inColumn,
    total: inColumn.reduce((sum, lane) => sum + lane.total, 0),
  }));

  return (
    // A container: the jump row shows or hides by the board's own width (`BoardLaneJump`).
    <div ref={boardRef} className="@container flex flex-col gap-4">
      <Alert tone="error" alsoToast onDismiss={() => setError(null)}>
        {error}
      </Alert>
      {/* What happens while a card is dragged or moved, for screen readers: always on the page,
          since a live region added with its text already in it is often not read out. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <BoardLaneJump columns={columns} row={rowRef} laneHeading={words.laneHeading} />
      <div
        ref={rowRef}
        role="group"
        aria-label={t('lanes')}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A box that scrolls must be reachable with the keyboard to be scrolled with it (WCAG 2.1.1).
        tabIndex={scrolls ? 0 : undefined}
        // `relative`: what's positioned inside (the text only screen readers get) is placed, and
        // cut off, in the row's box, so it never stretches the page sideways.
        className={cn('relative rounded-xl md:overflow-x-auto', focusRing)}
      >
        <div className="flex flex-col gap-4 md:flex-row md:gap-3">
          {columns.map(({ key, name, lanes: inColumn }) => (
            <BoardColumn
              key={key}
              column={key}
              name={name}
              words={words}
              lanes={inColumn.map((lane) => ({
                status: lane.status,
                name: names[lane.status],
                total: lane.total,
                shown: lane.items.length,
                latest: latest.includes(lane.status),
                seeAllHref: seeAll[lane.status],
                drop: dropOf(lane.status),
                cards: lane.items.map((card) => (
                  <BoardCard
                    key={card.id}
                    card={card}
                    names={names}
                    busy={shown.moving.includes(card.id)}
                    drag={dragKit}
                    onChoose={choose}
                  />
                )),
              }))}
              collapsed={folded.has(key)}
              drag={dragKit}
              onToggle={() =>
                setFolded((current) => {
                  const next = new Set(current);
                  if (!next.delete(key)) {
                    next.add(key);
                  }
                  return next;
                })
              }
            />
          ))}
        </div>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        onCloseAutoFocus={(event) => {
          // Back on the card's Move button: in its lane after Cancel, in its new lane after a move.
          event.preventDefault();
          if (asked) {
            focusCard(asked.card.id);
          }
        }}
        title={asked?.question.title ?? ''}
        description={asked?.question.description ?? ''}
        confirmLabel={asked?.question.confirmLabel ?? ''}
        cancelLabel={asked?.question.cancelLabel}
        tone="primary"
        onConfirm={() => {
          if (asked) {
            move(asked.card, asked.to);
          }
        }}
      />
    </div>
  );
}
