/**
 * @file The main navigation links in the sidebar: the dashboard for everyone,
 * then Requests (`requests-section.ts`), Projects and My tasks
 * (`projects-section.ts`) and the staff sections (`staff-sections.ts`) for
 * who gets them (`load-sections.ts`).
 */
'use client';

import { LayoutDashboard, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { currentItem, focusRing } from '@/components/ui/styles';
import cn from '@/lib/cn';

import PROJECTS_SECTION, { MY_TASKS_SECTION } from './projects-section';
import REQUESTS_SECTION from './requests-section';
import { type StaffSectionKey, staffSections } from './staff-sections';

/**
 * A navigation item: the dashboard, Requests, Projects, My tasks, then the
 * user's staff sections.
 */
interface NavItem {
  /** Where it goes. The item is current on this path and, unless `exact`, everything under it. */
  href: string;
  /** Its label (`navigation.items`). */
  key:
    | 'dashboard'
    | typeof REQUESTS_SECTION.key
    | typeof PROJECTS_SECTION.key
    | typeof MY_TASKS_SECTION.key
    | StaffSectionKey;
  /** Decorative icon. */
  icon: LucideIcon;
  /** Whether it's current on its own path only, not on what's under it (My tasks). */
  exact?: boolean;
  /**
   * Other paths whose pages under them it's current on, not the paths
   * themselves (Projects on a task's page, `/tasks/ABC-12`, but not on My
   * tasks, `/tasks`).
   */
  alsoUnder?: readonly string[];
}

/**
 * Whether a navigation item is current on a path.
 *
 * @param item - The item.
 * @param item.href - Where it goes.
 * @param item.exact - Whether it's current on its own path only.
 * @param item.alsoUnder - Other paths whose pages under them it's current on.
 * @param pathname - The current path.
 * @returns Whether it is.
 */
function isCurrent({ href, exact = false, alsoUnder = [] }: NavItem, pathname: string): boolean {
  return (
    pathname === href ||
    (!exact && pathname.startsWith(`${href}/`)) ||
    alsoUnder.some((path) => pathname.startsWith(`${path}/`))
  );
}

/**
 * Props for {@link NavLinks}.
 */
interface NavLinksProps {
  /**
   * The staff sections the user gets (`loadSections`), last; none for company
   * users.
   */
  sections: readonly StaffSectionKey[];
  /**
   * Whether the user gets the Requests section (`showsRequests`), after the
   * dashboard: whoever may raise a request or sees one. Left out, they don't.
   */
  requests?: boolean;
  /**
   * Whether the user gets the Projects section (`showsProjects`), after
   * Requests: while projects are on, for the staff who manage them and
   * everyone who sees one. Left out, they don't.
   */
  projects?: boolean;
  /**
   * Whether the user gets My tasks (`showsMyTasks`), after Projects: while
   * projects are on, for whoever works on one. Left out, they don't.
   */
  myTasks?: boolean;
  /** Called after a link is chosen (closes the mobile menu). */
  onNavigate?: () => void;
}

/**
 * The navigation list. The current page's link is marked with
 * `aria-current="page"` and highlighted (outlined in forced-colours mode,
 * `currentItem`).
 */
export default function NavLinks({
  sections,
  requests = false,
  projects = false,
  myTasks = false,
  onNavigate = undefined,
}: NavLinksProps) {
  const t = useTranslations('navigation');
  const pathname = usePathname();
  const labels: Record<NavItem['key'], string> = {
    dashboard: t('items.dashboard'),
    requests: t('items.requests'),
    projects: t('items.projects'),
    myTasks: t('items.myTasks'),
    users: t('items.users'),
    companies: t('items.companies'),
    reports: t('items.reports'),
    settings: t('items.settings'),
    logs: t('items.logs'),
  };
  const items: NavItem[] = [
    { href: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
    ...(requests ? [REQUESTS_SECTION] : []),
    ...(projects ? [PROJECTS_SECTION] : []),
    ...(myTasks ? [MY_TASKS_SECTION] : []),
    ...staffSections(sections),
  ];

  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => {
        const { href, key, icon: Icon } = item;
        const current = isCurrent(item, pathname);
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors',
                focusRing,
                currentItem,
                current
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className={cn('size-4', current && 'text-highlight')} />
              {labels[key]}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
