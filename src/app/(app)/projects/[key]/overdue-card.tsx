/**
 * @file The Overdue card of a project's Overview (decision 0094): the open
 * tasks past their due date, the ones overdue longest first, each as a line
 * (`TaskLine`), and a link to the whole list when there are more than the
 * card shows. Its text comes from `projects.overview.overdue`.
 */
import { getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import TextLink from '@/components/ui/text-link';
import { todayIn } from '@/lib/calendar';
import type { ProjectOverview } from '@/server/tasks';

import TaskLine from '../../_tasks/task-line';
import type { TasksLink } from './overview-links';

/**
 * The card of overdue tasks. It sits in the narrow column, so its lines wrap.
 *
 * @param props - Component props.
 * @param props.overdue - The project's overdue tasks, which the page leaves out when it has no open task.
 * @param props.timeZone - The reader's time zone, for what "today" is.
 * @param props.tasksLink - Builds a link to the Tasks list with filters.
 */
export default async function OverdueCard({
  overdue,
  timeZone,
  tasksLink,
}: {
  overdue: NonNullable<ProjectOverview['overdue']>;
  timeZone: string;
  tasksLink: TasksLink;
}) {
  const t = await getTranslations('projects.overview.overdue');
  const today = todayIn(timeZone);
  return (
    <Card title={t('title')} description={t('description')}>
      {overdue.total === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <ul aria-label={t('listLabel')} className="-my-2 flex flex-col divide-y divide-border">
            {overdue.tasks.map((task) => (
              <li key={task.reference} className="flex items-start gap-2 py-2">
                <TaskLine task={task} today={today} />
              </li>
            ))}
          </ul>
          {overdue.total > overdue.tasks.length && (
            // The list starts on its open tasks, which is what the number counts.
            <p className="text-sm">
              <TextLink href={tasksLink({ due: 'overdue' })} standalone>
                {t('seeAll', { count: overdue.total })}
              </TextLink>
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
