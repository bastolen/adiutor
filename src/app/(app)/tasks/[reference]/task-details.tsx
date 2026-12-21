/**
 * @file The Details card of a task's page (decision 0088), next to its
 * description and activity: the task it's a subtask of, its status, who
 * it's assigned to and who's subscribed, its priority, due date and
 * project, its time (how much is logged against its estimate), and who
 * created it and when, each with the button that changes it, and, once it
 * has them, its milestone and labels, each with a "⋯" menu. Its text comes
 * from `tasks.detail` and `tasks.due`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import DetailRow, { detailList } from '@/components/ui/detail-row';
import Popover from '@/components/ui/popover';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes, todayIn } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import getReaderTimes from '@/lib/i18n/request-times';
import { taskPath } from '@/lib/tasks';
import type { TaskView } from '@/server/tasks';

import LabelBadge from '../../_projects/label-badge';
import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from '../../_tasks/task-badges';
import TaskPersonLine, { TaskAvatar, TaskPeopleAvatars } from '../../_tasks/task-person';
import timeSummary from './task-time-summary';

/** The most subscribers shown as an avatar; a block after them says how many more there are. */
const MAX_SUBSCRIBER_AVATARS = 4;

/**
 * The Details card. A short value stands beside its name, a control, a list
 * or a value of two lines below it (`DetailRow`), and each button stands
 * with what it changes.
 *
 * - A subtask's parent task, by its number (a link to its page) and title.
 * - The status is a select for whoever may change the task now, a label for
 *   everyone else.
 * - Everyone who reads the project sees who it's assigned to, one person per
 *   line with their avatar, by name (linked for the staff).
 * - The subscribers are a row of avatars: the first few, then how many more
 *   there are. The row is a button that opens their names. Under it is
 *   Subscribe or Unsubscribe.
 * - The due date says when it's overdue (`TaskDueBadge`: due before the
 *   reader's today and still worked on), in words as well as in colour; a
 *   task without one says so.
 * - Its milestone (its name, when it's due and "Closed" when it is), and its
 *   labels as badges, each only once the task has them, with a "⋯" menu for
 *   whoever may change them.
 * - The time says how much is logged against the estimate, or that there is no estimate.
 * - The project links to its page.
 * - Who created it (linked for the staff) and when.
 *
 * In one column next to the main column on a wide screen, and in two
 * columns above the activity otherwise, in one on a phone.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.statusControl - The status select, instead of the status label.
 * @param props.actions - What the reader may do to the task as a whole, at the bottom of the card.
 * @param props.changeAssignees - The button that changes who it's assigned to.
 * @param props.subscription - "Subscribe" or "Unsubscribe".
 * @param props.changeSubscribers - The button that changes other people's subscriptions.
 * @param props.milestoneMenu - The "⋯" menu of the Milestone row.
 * @param props.labelsMenu - The "⋯" menu of the Labels row.
 */
export default async function TaskDetails({
  task,
  statusControl = null,
  actions = null,
  changeAssignees = null,
  subscription = null,
  changeSubscribers = null,
  milestoneMenu = null,
  labelsMenu = null,
}: {
  task: TaskView;
  statusControl?: ReactNode;
  actions?: ReactNode;
  changeAssignees?: ReactNode;
  subscription?: ReactNode;
  changeSubscribers?: ReactNode;
  milestoneMenu?: ReactNode;
  labelsMenu?: ReactNode;
}) {
  const [t, tDue, tDuration, locale, timeZone, times] = await Promise.all([
    getTranslations('tasks.detail'),
    getTranslations('tasks.due'),
    getTranslations('common.duration'),
    getLocale(),
    getTimeZone(),
    getReaderTimes(),
  ]);
  const subscriberAvatars = task.subscribers.slice(0, MAX_SUBSCRIBER_AVATARS);
  const moreSubscribers = task.subscribers.length - subscriberAvatars.length;
  const timeSaid = timeSummary(task.estimateMinutes, task.time.totalMinutes, (minutes) =>
    tDuration('text', hoursAndMinutes(minutes)),
  );

  return (
    <Card id="task-details" title={t('details')}>
      <dl className={detailList}>
        {task.parent && (
          <DetailRow term={t('parent')} layout="below">
            <p className="wrap-anywhere">
              <TextLink href={taskPath(task.parent.reference)} className="font-mono">
                {task.parent.reference}
              </TextLink>{' '}
              {task.parent.title}
            </p>
          </DetailRow>
        )}
        <DetailRow term={t('status')} layout={statusControl ? 'below' : 'beside'}>
          {statusControl || <TaskStatusBadge status={task.status} wrap />}
        </DetailRow>
        <DetailRow term={t('assignedTo')} layout="below" change={changeAssignees}>
          {task.assignees.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {task.assignees.map((person, index) => (
                // eslint-disable-next-line react/no-array-index-key -- readers at a company get no IDs, and the list is read whole on each render
                <li key={index} className="flex min-w-0 items-center gap-2">
                  <TaskAvatar person={person} size="xs" />
                  <TaskPersonLine person={person} />
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-muted-foreground">{t('notAssigned')}</span>
          )}
        </DetailRow>
        <DetailRow
          term={t('subscribers')}
          layout="below"
          change={changeSubscribers}
          more={subscription}
        >
          {task.subscribers.length > 0 ? (
            <div className="flex">
              <Popover
                label={t('subscribers')}
                triggerLabel={t('showSubscribers', { count: task.subscribers.length })}
                trigger={
                  <TaskPeopleAvatars
                    people={subscriberAvatars}
                    more={
                      moreSubscribers > 0 ? t('moreSubscribers', { count: moreSubscribers }) : null
                    }
                  />
                }
              >
                <ul className="flex flex-col gap-2">
                  {task.subscribers.map((person, index) => (
                    // eslint-disable-next-line react/no-array-index-key -- readers at a company get no IDs, and the list is read whole on each render
                    <li key={index} className="flex min-w-0 items-center gap-2">
                      <TaskAvatar person={person} size="xs" />
                      <TaskPersonLine person={person} />
                    </li>
                  ))}
                </ul>
              </Popover>
            </div>
          ) : (
            <span className="text-muted-foreground">{t('noSubscribers')}</span>
          )}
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
        {task.milestone && (
          <DetailRow term={t('milestone.term')} layout="below" menu={milestoneMenu}>
            <div className="flex flex-col gap-1">
              <span className="wrap-anywhere">{task.milestone.name}</span>
              {(task.milestone.dueOn || task.milestone.closed) && (
                <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                  {task.milestone.dueOn && (
                    <time dateTime={task.milestone.dueOn}>
                      {t('milestone.due', {
                        date: formatCalendarDay(task.milestone.dueOn, locale),
                      })}
                    </time>
                  )}
                  {task.milestone.closed && <Badge tone="neutral">{t('milestone.closed')}</Badge>}
                </span>
              )}
            </div>
          </DetailRow>
        )}
        {task.labels.length > 0 && (
          <DetailRow term={t('labels.term')} layout="below" menu={labelsMenu}>
            <ul className="flex flex-wrap gap-1.5">
              {task.labels.map(({ key, name, tone }) => (
                <li key={key} className="flex min-w-0">
                  <LabelBadge name={name} tone={tone} wrap />
                </li>
              ))}
            </ul>
          </DetailRow>
        )}
        <DetailRow term={t('time.title')}>
          <span className={timeSaid.kind === 'none' ? 'text-muted-foreground' : undefined}>
            {t('time.summary', { ...timeSaid })}
          </span>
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
              {times.dateTime(task.createdAt)}
            </time>
          </div>
        </DetailRow>
      </dl>
      {actions && <div className="mt-4 border-t border-border pt-4">{actions}</div>}
    </Card>
  );
}
