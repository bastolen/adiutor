/**
 * @file The shortcuts on the dashboard: a tile for Requests for who gets it
 * (`requests-section.ts`), which counts the open requests for the staff, one
 * for the requests assigned to the staff who work on them, one for the
 * overdue requests for the staff, one for Projects for who gets it and one
 * for My tasks (`projects-section.ts`), then one for each staff section the
 * user gets (`staff-sections.ts`). Assigned to you, Overdue and My tasks
 * count what needs something from the user or the staff, so at 0 they aren't
 * there (decision 0101). The tiles that count show their number large. A
 * company user's tiles are rows across the page, where the sentence says the
 * number. The first tile is as wide as the last row of tiles would leave
 * empty, so every row below it is full.
 */
import { AlarmClock, ArrowRight, ChevronRight, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import IconTile from '@/components/ui/icon-tile';
import { focusRing } from '@/components/ui/styles';
import cn from '@/lib/cn';

import PROJECTS_SECTION, { MY_TASKS_SECTION } from '../projects-section';
import REQUESTS_SECTION from '../requests-section';
import { type StaffSectionKey, staffSections } from '../staff-sections';

/**
 * The tile of the requests assigned to the viewer: the Requests list with
 * its assignee filter on "Me".
 */
const ASSIGNED_TILE = { key: 'assigned', href: '/requests?assignee=me', icon: UserRound } as const;

/**
 * The tile of the requests with an overdue SLA deadline (decision 0061): the
 * Requests list with its deadline filter on "Overdue".
 */
const OVERDUE_TILE = {
  key: 'overdue',
  href: '/requests?deadline=overdue',
  icon: AlarmClock,
} as const;

/**
 * A tile's section: Requests, the requests assigned to the viewer, the overdue
 * requests, Projects, My tasks, or a staff section.
 */
type ShortcutKey =
  | typeof REQUESTS_SECTION.key
  | typeof ASSIGNED_TILE.key
  | typeof OVERDUE_TILE.key
  | typeof PROJECTS_SECTION.key
  | typeof MY_TASKS_SECTION.key
  | StaffSectionKey;

/**
 * Props for {@link Shortcuts}.
 */
interface ShortcutsProps {
  /** The staff sections the user gets (`loadSections`); none for company users. */
  sections: readonly StaffSectionKey[];
  /**
   * Whether the user gets the Requests tile (`showsRequests`), first: whoever
   * may raise a request or sees one. Left out, they don't.
   */
  requests?: boolean;
  /**
   * How many open requests (new or reopened, and not picked up yet) the user may see, for
   * the staff (`countOpenRequests`); `null` or left out for company users,
   * whose Requests says what it holds instead.
   */
  openRequests?: number | null;
  /**
   * How many active requests are assigned to the user, for the staff who
   * work on requests (`countAssignedRequests`); `null` or left out for
   * everyone else. No tile without any.
   */
  assigned?: number | null;
  /**
   * How many requests still worked on have an overdue SLA deadline, for the
   * staff once Adiutor has any SLA (`countOverdueRequests`); `null` or left
   * out for everyone else, and while there is no SLA. No tile without any.
   */
  overdue?: number | null;
  /**
   * Whether the user gets the Projects tile (`showsProjects`), after the
   * request tiles: while projects are on, for the staff who manage them and
   * everyone who sees one. Left out, they don't.
   */
  projects?: boolean;
  /**
   * How many open tasks are assigned to the user, for whoever works on a
   * project while projects are on (`countMyOpenTasks`), after Projects;
   * `null` or left out for everyone else. No tile without any.
   */
  myTasks?: number | null;
  /**
   * Tiles in a grid (the default), or rows across the page, like the rows of
   * the "Your companies" card, for a company user's few shortcuts.
   */
  layout?: 'tiles' | 'rows';
}

/**
 * A tile's number, large in its top corner. Its sentence says the number too,
 * so it's hidden from screen readers and comes last, after the tile's name.
 *
 * @param props - Component props.
 * @param props.count - The number.
 * @param props.alarming - Whether any at all is a bad sign, which shows in red.
 */
function Figure({ count, alarming }: { count: number; alarming: boolean }) {
  const t = useTranslations('dashboard.shortcuts');
  const some = alarming ? 'text-danger' : 'text-foreground';
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute top-5 right-5 text-3xl leading-10 font-semibold tabular-nums',
        count === 0 ? 'text-muted-foreground' : some,
      )}
    >
      {t('figure', { count })}
    </span>
  );
}

/**
 * How many columns the first tile spans so that the tiles after it fill
 * every row: the room the last row would otherwise leave empty, and 1 when the
 * rows are full already.
 *
 * @param count - How many tiles there are, the first included.
 * @param columns - How many columns the grid has.
 * @returns The span, from 1 to `columns`.
 */
export function firstTileSpan(count: number, columns: number): number {
  return ((columns - (count % columns)) % columns) + 1;
}

/** The first tile's span from 640px (two columns), as whole class names for Tailwind. */
const SPAN_IN_TWO: Record<number, string> = { 1: '', 2: 'sm:col-span-2' };

/**
 * How many columns the grid has from 1536px: four, unless the first tile would then
 * span more than half the row (with two, five or six tiles), where three make it
 * at most two wide: a wider tile holds one short line across the page. A tile
 * alone fills the row whatever the columns.
 *
 * @param count - How many tiles there are, the first included.
 * @returns 3 or 4.
 */
export function wideColumns(count: number): 3 | 4 {
  return firstTileSpan(count, 4) > 2 ? 3 : 4;
}

/** The grid's columns from 1536px, as whole class names for Tailwind. */
const WIDE_COLUMNS: Record<3 | 4, string> = { 3: '2xl:grid-cols-3', 4: '2xl:grid-cols-4' };

/**
 * The first tile's span from 1536px, as whole class names for Tailwind. A
 * span of 1 is written too, to undo the span of two columns below 1536px.
 */
const WIDE_SPAN: Record<number, string> = {
  1: '2xl:col-span-1',
  2: '2xl:col-span-2',
  3: '2xl:col-span-3',
  4: '2xl:col-span-4',
};

/**
 * A grid of shortcut tiles, each a link with an icon, title and description.
 * One column on phones, two from 640px and four from 1536px, where a page has
 * its full width (three when four would make the first tile wider than half the
 * row, {@link wideColumns}). The first tile (Requests, for who gets it) spans the
 * columns the last row would leave empty ({@link firstTileSpan}), so every row
 * after it is full. As rows, each is as wide as the page. Its text comes from the
 * `dashboard` namespace.
 *
 * @returns The tiles, or nothing for someone who gets none.
 */
export default function Shortcuts({
  sections,
  requests = false,
  openRequests = null,
  assigned = null,
  overdue = null,
  projects = false,
  myTasks = null,
  layout = 'tiles',
}: ShortcutsProps) {
  const t = useTranslations('dashboard');
  const rows = layout === 'rows';
  const figures: Partial<Record<ShortcutKey, number>> = {
    ...(openRequests !== null && { requests: openRequests }),
    ...(assigned && { assigned }),
    ...(overdue && { overdue }),
    ...(myTasks && { myTasks }),
  };
  const text: Record<ShortcutKey, { title: string; description: string }> = {
    requests: {
      title: t('shortcuts.requests.title'),
      description:
        openRequests === null
          ? t('shortcuts.requests.description')
          : t('shortcuts.requests.open', { count: openRequests }),
    },
    assigned: {
      title: t('shortcuts.assigned.title'),
      description: t('shortcuts.assigned.description', { count: assigned ?? 0 }),
    },
    overdue: {
      title: t('shortcuts.overdue.title'),
      description: t('shortcuts.overdue.description', { count: overdue ?? 0 }),
    },
    projects: {
      title: t('shortcuts.projects.title'),
      description: t('shortcuts.projects.description'),
    },
    myTasks: {
      title: t('shortcuts.myTasks.title'),
      description: t('shortcuts.myTasks.description', { count: myTasks ?? 0 }),
    },
    users: { title: t('shortcuts.users.title'), description: t('shortcuts.users.description') },
    companies: {
      title: t('shortcuts.companies.title'),
      description: t('shortcuts.companies.description'),
    },
    reports: {
      title: t('shortcuts.reports.title'),
      description: t('shortcuts.reports.description'),
    },
    settings: {
      title: t('shortcuts.settings.title'),
      description: t('shortcuts.settings.description'),
    },
    logs: { title: t('shortcuts.logs.title'), description: t('shortcuts.logs.description') },
  };

  const tiles = [
    ...(requests ? [REQUESTS_SECTION] : []),
    // Without anything that needs doing, neither these nor My tasks are there.
    ...(assigned ? [ASSIGNED_TILE] : []),
    ...(overdue ? [OVERDUE_TILE] : []),
    ...(projects ? [PROJECTS_SECTION] : []),
    ...(myTasks ? [MY_TASKS_SECTION] : []),
    ...staffSections(sections),
  ];
  if (tiles.length === 0) {
    return null;
  }
  // The first tile spans what the last row would leave empty, in two columns and from 1536px.
  const firstTileWidth = rows
    ? undefined
    : cn(
        SPAN_IN_TWO[firstTileSpan(tiles.length, 2)],
        WIDE_SPAN[firstTileSpan(tiles.length, wideColumns(tiles.length))],
      );

  return (
    <ul
      className={cn(
        'grid gap-4',
        !rows && ['sm:grid-cols-2', WIDE_COLUMNS[wideColumns(tiles.length)]],
      )}
    >
      {tiles.map(({ key, href, icon }, index) => (
        <li key={href} className={index === 0 ? firstTileWidth : undefined}>
          <Link
            href={href}
            className={cn(
              'group relative flex h-full gap-4 rounded-xl border border-border bg-surface shadow-xs transition-colors hover:border-border-strong',
              rows ? 'items-center px-6 py-4' : 'flex-col p-5',
              focusRing,
            )}
          >
            <IconTile icon={icon} tone="primary" />
            <span className={cn('flex flex-col gap-1', rows && 'min-w-0 flex-1')}>
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                {text[key].title}
                {!rows && (
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                )}
              </span>
              <span className="text-sm text-muted-foreground">{text[key].description}</span>
            </span>
            {rows && (
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              />
            )}
            {/* As rows, the number has no corner of its own: the sentence says it. */}
            {!rows && figures[key] !== undefined && (
              <Figure count={figures[key]} alarming={key === OVERDUE_TILE.key} />
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
