/**
 * @file Heading and tabs shown at the top of every page of a project
 * (decision 0088): its Overview, its Tasks and, for who may change it, its
 * Settings. Rendered by the project's layout (`layout.tsx`), so they stay
 * while the tabs change.
 */
import { FolderKanban } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import IconTile from '@/components/ui/icon-tile';
import PageHeader from '@/components/ui/page-header';
import SegmentTabNav from '@/components/ui/segment-tab-nav';
import type { ProjectPermission } from '@/lib/authz/projects';

/** A project page tab's route segment, below the project's own page. */
type TabSegment = 'tasks' | 'settings';

/**
 * The project's tabs, with the route segment each opens (`null` for the
 * Overview, its first page), the other segments it stands for (Tasks for
 * the board too, its other view) and the permissions of which each needs
 * one: everyone who reads the project gets its Overview and its Tasks.
 */
const TABS: readonly {
  segment: TabSegment | null;
  alsoOn?: readonly string[];
  anyOf: readonly ProjectPermission[];
}[] = [
  { segment: null, anyOf: ['project:view'] },
  { segment: 'tasks', alsoOn: ['board'], anyOf: ['project:view'] },
  { segment: 'settings', anyOf: ['project:edit', 'project:manage'] },
];

/**
 * Props for {@link ProjectHeader}.
 */
interface ProjectHeaderProps {
  /** The project's key. */
  projectKey: string;
  /** Its name. */
  name: string;
  /** Whether it's archived. */
  archived: boolean;
  /** What the reader may do there. */
  permissions: ReadonlySet<ProjectPermission>;
}

/**
 * The project's name (the page's `h1`), its key, "Archived" when it is, and
 * the tabs the reader may open: the Overview and the Tasks for every reader,
 * and the Settings for those who manage or edit the project. As on a
 * company's pages, a tab bar shows only with more than one tab, which every
 * reader has now. The tabs are a navigation landmark, with the current one
 * (from the URL, so a task's form keeps Tasks current) marked
 * `aria-current="page"`. Its text comes from `projects.header`.
 */
export default function ProjectHeader({
  projectKey,
  name,
  archived,
  permissions,
}: ProjectHeaderProps) {
  const t = useTranslations('projects.header');
  const labels: Record<TabSegment | 'overview', string> = {
    overview: t('tabs.overview'),
    tasks: t('tabs.tasks'),
    settings: t('tabs.settings'),
  };
  const tabs = TABS.filter(({ anyOf }) => anyOf.some((permission) => permissions.has(permission)));
  return (
    <PageHeader
      title={<span className="wrap-anywhere">{name}</span>}
      leading={<IconTile icon={FolderKanban} tone="primary" size="lg" />}
      back={{ href: '/projects', label: t('back') }}
      description={
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge>
            <span className="sr-only">{t('key')} </span>
            <span className="font-mono">{projectKey}</span>
          </Badge>
          {archived && <Badge tone="neutral">{t('archived')}</Badge>}
        </span>
      }
    >
      {tabs.length > 1 && (
        <SegmentTabNav
          label={t('sections')}
          items={tabs.map(({ segment, alsoOn }) => ({
            href: `/projects/${projectKey}${segment ? `/${segment}` : ''}`,
            label: labels[segment ?? 'overview'],
            segment,
            alsoOn,
          }))}
        />
      )}
    </PageHeader>
  );
}
