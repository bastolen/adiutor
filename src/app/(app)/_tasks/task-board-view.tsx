/**
 * @file A project's board on the server (`/projects/ABC/board`): it reads
 * the same filters as the Tasks table (`loadTaskFilters`), loads the lanes
 * (`listTaskBoard`) and renders each card's content, then hands the lanes
 * to the browser part (`task-board.tsx`), which moves cards. Its text comes
 * from `tasks` (the lanes' names, the cards' labels, `tasks.board`) and
 * `common.board` (the cards per lane).
 */
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { getTimeZone, getTranslations } from 'next-intl/server';

import { PageSizeLinks } from '@/components/ui/pagination';
import RelativeTime from '@/components/ui/relative-time';
import RowLink from '@/components/ui/row-link';
import type { BoardLaneState } from '@/lib/board';
import { todayIn } from '@/lib/calendar';
import cn from '@/lib/cn';
import { formatList } from '@/lib/format';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { PAGE_SIZES } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import {
  projectBoardPath,
  projectTasksPath,
  TASK_BOARD_LANES,
  taskPath,
  type TaskStatus,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { listTaskBoard, type TaskBoardCard } from '@/server/tasks';

import { TaskDueBadge, TaskPriorityBadge } from './task-badges';
import TaskBoard, { type TaskBoardCardView } from './task-board';
import { loadTaskFilters, TaskFilterBar, taskFilterParams } from './task-filters';
import { TaskLabelBadges } from './task-milestone-labels';
import { TaskPeopleAvatars, useTaskPersonName } from './task-person';
import TaskSearchFound from './task-search-found';
import { TaskParentNote } from './task-table';
import TaskViewToggle from './task-view-toggle';

/**
 * What a card says above its footer: its number, its title (a link
 * stretched over the card, so the whole card opens the task), where a
 * search found it when that's outside its title and number, and its
 * priority and due date, which says so when it's overdue, and its labels.
 *
 * @param props - Component props.
 * @param props.card - The card's task.
 * @param props.today - Today in the reader's time zone, for what's overdue.
 */
function CardBody({ card, today }: { card: TaskBoardCard; today: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* A subtask names its parent beside its number, as the Tasks table does. */}
      <span
        className={cn(
          'flex flex-wrap gap-x-2 text-xs text-muted-foreground',
          // Room for the grip a card that can be dragged gets from tablet width, in its corner.
          card.moves.length > 0 && 'md:pr-7',
        )}
      >
        <span className="font-mono wrap-anywhere">{card.reference}</span>
        {card.parent && <TaskParentNote parent={card.parent} />}
      </span>
      {/* The link covers the whole card, so the card is one click target. It isn't dragged
          itself: a drag from the grip moves the card, never the link's address. */}
      <span className="text-sm">
        <RowLink href={taskPath(card.reference)} draggable={false}>
          <span className="wrap-anywhere">{card.title}</span>
        </RowLink>
      </span>
      {card.found && <TaskSearchFound found={card.found} />}
      <span className="flex flex-wrap items-center gap-1.5">
        <TaskPriorityBadge priority={card.priority} />
        {card.dueOn && <TaskDueBadge due={card.dueOn} status={card.status} today={today} wrap />}
      </span>
      <TaskLabelBadges labels={card.labels} />
    </div>
  );
}

/**
 * A card's footer: who it's assigned to, as avatars with each name on hover
 * (in a copy of the card's link, above the stretched one, left out of the
 * keyboard's and screen readers' way, which get the names as text), and
 * when it last had activity.
 *
 * @param props - Component props.
 * @param props.card - The card's task.
 */
function CardMeta({ card }: { card: TaskBoardCard }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {card.assignees.length > 0 && (
        <>
          <Link
            href={taskPath(card.reference)}
            tabIndex={-1}
            aria-hidden="true"
            draggable={false}
            className="relative z-10 inline-flex w-fit"
          >
            <TaskPeopleAvatars people={card.assignees} wrap />
          </Link>
          <span className="sr-only">
            {t('list.assignedToNames', {
              names: formatList(card.assignees.map(nameOf), locale),
            })}
          </span>
        </>
      )}
      <span>
        <span className="sr-only">{t('board.lastActivity')}</span>{' '}
        <RelativeTime date={card.lastActivityAt} />
      </span>
    </span>
  );
}

/**
 * Props for {@link TaskBoardView}.
 */
interface TaskBoardViewProps {
  /** The project's key. */
  projectKey: string;
  /** The reader. */
  actor: Actor;
  /** The page's query parameters: the search, the filters, the sort and the cards per lane. */
  searchParams: SearchParams;
}

/**
 * A project's board: the List | Board toggle, the Tasks table's filters
 * without its status links (the lanes are the statuses) and with "Cards
 * per lane" (25, 50 or 100, as links, like the table's rows per page), and
 * the lanes, in four columns (Closed holds Done above Cancelled). Lanes
 * aren't tables, so they have no pages: an open lane shows the first cards
 * in the table's sort, a closed one its latest five, and a lane with more
 * links to the Tasks table of them all ("See all 12": `?status=` with the
 * board's filters and sort).
 *
 * @returns The toggle, the filters and the board.
 */
export default async function TaskBoardView({
  projectKey,
  actor,
  searchParams,
}: TaskBoardViewProps) {
  const [filters, t, tTasks, tTables, timeZone] = await Promise.all([
    loadTaskFilters(actor, projectKey, searchParams),
    getTranslations('common.board'),
    getTranslations('tasks'),
    getTranslations('tables'),
    getTimeZone(),
  ]);
  const { search, priority, due, assignee, milestone, labels, requested } = filters;
  const board = await listTaskBoard(appContext, actor, projectKey, {
    search,
    priority,
    due,
    assignee,
    milestone,
    labels,
    timeZone,
    sort: requested.sort,
    dir: requested.dir,
    size: requested.size,
  });

  const params = taskFilterParams(filters, false);
  const state = { ...requested, page: 1 };
  const boardTable = createPageUrl(projectBoardPath(projectKey), params, tTables).table(
    PROJECT_TASKS_TABLE,
    state,
  );
  // "See all" opens the Tasks table with the board's filters, sort and size, and the lane's status.
  const listTable = createPageUrl(projectTasksPath(projectKey), params, tTables).table(
    PROJECT_TASKS_TABLE,
    state,
  );
  const names = Object.fromEntries(
    TASK_BOARD_LANES.map((status) => [status, tTasks('status.label', { status })]),
  ) as Record<TaskStatus, string>;
  const seeAll = Object.fromEntries(
    TASK_BOARD_LANES.map((status) => [status, listTable.withParams({ status })]),
  ) as Record<TaskStatus, string>;
  const today = todayIn(timeZone);
  const lanes = board.lanes.map((lane): BoardLaneState<TaskStatus, TaskBoardCardView> => ({
    status: lane.status,
    total: lane.total,
    items: lane.items.map((card) => ({
      id: card.reference,
      reference: card.reference,
      status: card.status,
      moves: card.moves,
      body: <CardBody card={card} today={today} />,
      meta: <CardMeta card={card} />,
    })),
  }));

  return (
    <>
      <div className="flex flex-col gap-4">
        <TaskViewToggle view="board" projectKey={projectKey} filters={filters} />
        <TaskFilterBar filters={filters} table={boardTable} params={params} sortable>
          <PageSizeLinks
            label={t('cardsPerLane')}
            groupLabel={t('cardsPerLane')}
            optionLabel={(size) => t('cardsPerLaneOption', { size })}
            sizes={PAGE_SIZES.map((size) => ({
              size,
              href: boardTable.sizeHref(size),
              current: size === board.size,
            }))}
          />
        </TaskFilterBar>
      </div>
      <TaskBoard lanes={lanes} names={names} seeAll={seeAll} />
    </>
  );
}
