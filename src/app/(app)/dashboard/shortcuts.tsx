/**
 * @file The shortcuts on the dashboard: a tile for Requests, which everyone
 * gets (`requests-section.ts`), one for the requests assigned to the staff
 * who work on them, one for the overdue requests for the staff, then one for
 * each staff section the user may see (`staff-sections.ts`).
 */
import { AlarmClock, ArrowRight, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import IconTile from '@/components/ui/icon-tile';
import { focusRing } from '@/components/ui/styles';
import cn from '@/lib/cn';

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
 * requests, or a staff section.
 */
type ShortcutKey =
  | typeof REQUESTS_SECTION.key
  | typeof ASSIGNED_TILE.key
  | typeof OVERDUE_TILE.key
  | StaffSectionKey;

/**
 * Props for {@link Shortcuts}.
 */
interface ShortcutsProps {
  /** The staff sections the user may see (`staffSectionKeys`); none for company users. */
  sections: readonly StaffSectionKey[];
  /**
   * How many active requests are assigned to the user, for the staff who
   * work on requests (`countAssignedRequests`); `null` or left out for
   * everyone else, who get no tile for it.
   */
  assigned?: number | null;
  /**
   * How many requests still worked on have an overdue SLA deadline, for the
   * staff (`countOverdueRequests`); `null` or left out for everyone else, who
   * get no tile for it.
   */
  overdue?: number | null;
}

/**
 * A grid of shortcut tiles, each a link with an icon, title and description.
 * One column on phones, two from 640px and four from 1536px, where a page has
 * its full width, however many tiles there are: the tiles of a last row that
 * isn't full keep the others' width, and so does the single Requests tile of a
 * company user. Its text comes from the `dashboard`
 * namespace.
 */
export default function Shortcuts({ sections, assigned = null, overdue = null }: ShortcutsProps) {
  const t = useTranslations('dashboard');
  const text: Record<ShortcutKey, { title: string; description: string }> = {
    requests: {
      title: t('shortcuts.requests.title'),
      description: t('shortcuts.requests.description'),
    },
    assigned: {
      title: t('shortcuts.assigned.title'),
      description: t('shortcuts.assigned.description', { count: assigned ?? 0 }),
    },
    overdue: {
      title: t('shortcuts.overdue.title'),
      description: t('shortcuts.overdue.description', { count: overdue ?? 0 }),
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

  return (
    <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
      {[
        REQUESTS_SECTION,
        ...(assigned === null ? [] : [ASSIGNED_TILE]),
        ...(overdue === null ? [] : [OVERDUE_TILE]),
        ...staffSections(sections),
      ].map(({ key, href, icon }) => (
        <li key={href}>
          <Link
            href={href}
            className={cn(
              'group flex h-full flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-xs transition-colors hover:border-border-strong',
              focusRing,
            )}
          >
            <IconTile icon={icon} tone="primary" />
            <span className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                {text[key].title}
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                />
              </span>
              <span className="text-sm text-muted-foreground">{text[key].description}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
