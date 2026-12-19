/**
 * @file The Tasks card of a project's Overview (decision 0094): how many
 * tasks are in each status, each number a link to the Tasks list in that
 * status while there is something to show, and for a project without any
 * task a note, with "New task" for whoever may create one. Its text comes
 * from `projects.overview.tasks`, the statuses' names from `tasks.status`.
 */
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import StatLinks from '@/components/ui/stat-links';
import type { ProjectPermission } from '@/lib/authz/projects';
import { mayCreateTask, newTaskPath, TASK_STATUSES } from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import type { ProjectOverview } from '@/server/tasks';

import type { TasksLink } from './overview-links';

/**
 * The card of tasks per status.
 *
 * @param props - Component props.
 * @param props.projectKey - The project's key.
 * @param props.archived - Whether the project is archived: nobody creates tasks in it.
 * @param props.permissions - What the reader may do in the project.
 * @param props.actor - The reader.
 * @param props.overview - The project's counts.
 * @param props.tasksLink - Builds a link to the Tasks list with filters.
 */
export default async function OverviewTasksCard({
  projectKey,
  archived,
  permissions,
  actor,
  overview,
  tasksLink,
}: {
  projectKey: string;
  archived: boolean;
  permissions: ReadonlySet<ProjectPermission>;
  actor: Actor;
  overview: Pick<ProjectOverview, 'statuses' | 'total'>;
  tasksLink: TasksLink;
}) {
  const [t, tTasks, tList, locale] = await Promise.all([
    getTranslations('projects.overview.tasks'),
    getTranslations('tasks'),
    getTranslations('tasks.list'),
    getLocale(),
  ]);
  const numbers = new Intl.NumberFormat(locale);
  // As the Tasks list decides who gets its "New task".
  const canCreate = mayCreateTask(permissions) && !archived && actor.signedInAs === null;
  return (
    <Card title={t('title')} description={overview.total > 0 ? t('description') : undefined}>
      {overview.total === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">{t('none')}</p>
          {canCreate && (
            <Button asChild>
              <Link href={newTaskPath(projectKey)}>
                <Plus aria-hidden="true" className="size-4" />
                {tList('new')}
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <StatLinks
          label={t('listLabel')}
          items={TASK_STATUSES.map((status) => ({
            key: status,
            value: numbers.format(overview.statuses[status]),
            label: tTasks('status.label', { status }),
            // A status in the list is asked for by name, whichever the list starts on.
            href: overview.statuses[status] > 0 ? tasksLink({ status }) : null,
          }))}
        />
      )}
    </Card>
  );
}
