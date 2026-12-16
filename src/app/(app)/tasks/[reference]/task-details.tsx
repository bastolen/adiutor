/**
 * @file The Details card of a task's page (decision 0088), next to its
 * description and activity: its status, priority, due date, project, and
 * who created it and when. Its text comes from `tasks.detail` and
 * `tasks.due`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import DetailRow, { detailList } from '@/components/ui/detail-row';
import TextLink from '@/components/ui/text-link';
import { todayIn } from '@/lib/calendar';
import { formatDateTime } from '@/lib/format';
import type { TaskView } from '@/server/tasks';

import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from '../../_tasks/task-badges';
import TaskPersonLine, { TaskAvatar } from '../../_tasks/task-person';

/**
 * The Details card. A short value stands beside its name, a control or a
 * value of two lines below it (`DetailRow`).
 *
 * - The status is a select for whoever may change the task now, a label for
 *   everyone else.
 * - The due date says when it's overdue (`TaskDueBadge`: due before the
 *   reader's today and still worked on), in words as well as in colour; a
 *   task without one says so.
 * - The project links to its page.
 * - Who created it (linked for the staff) and when.
 *
 * In one column next to the main column on a wide screen, and in two
 * columns above the activity otherwise, in one on a phone.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.statusControl - The status select, instead of the status label.
 */
export default async function TaskDetails({
  task,
  statusControl = null,
}: {
  task: TaskView;
  statusControl?: ReactNode;
}) {
  const [t, tDue, locale, timeZone] = await Promise.all([
    getTranslations('tasks.detail'),
    getTranslations('tasks.due'),
    getLocale(),
    getTimeZone(),
  ]);

  return (
    <Card title={t('details')}>
      <dl className={detailList}>
        <DetailRow term={t('status')} layout={statusControl ? 'below' : 'beside'}>
          {statusControl || <TaskStatusBadge status={task.status} wrap />}
        </DetailRow>
        <DetailRow term={t('priority')}>
          <TaskPriorityBadge priority={task.priority} short />
        </DetailRow>
        <DetailRow term={t('due')}>
          {task.dueOn ? (
            <TaskDueBadge due={task.dueOn} status={task.status} today={todayIn(timeZone)} short />
          ) : (
            <span className="text-muted-foreground">{tDue('none')}</span>
          )}
        </DetailRow>
        <DetailRow term={t('project')}>
          <TextLink standalone href={`/projects/${task.project.key}`} className="wrap-anywhere">
            {task.project.name}
          </TextLink>
        </DetailRow>
        <DetailRow term={t('created')} layout="below">
          <div className="flex flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2">
              <TaskAvatar person={task.createdBy} size="xs" />
              <TaskPersonLine person={task.createdBy} />
            </div>
            <time dateTime={task.createdAt.toISOString()} className="text-muted-foreground">
              {formatDateTime(task.createdAt, locale, timeZone)}
            </time>
          </div>
        </DetailRow>
      </dl>
    </Card>
  );
}
