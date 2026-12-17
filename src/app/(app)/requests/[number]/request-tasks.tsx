/**
 * @file The Tasks card of a request's page, under its related requests
 * (decision 0090): the tasks linked to the request in projects its reader
 * sees, each by its number (a link to its page), its title, its project and
 * its status. The staff who work on requests and on a project link one of
 * its tasks, remove a link, and turn the request into a task in a project
 * they pick. Its text comes from `requests.tasks`.
 */
import { getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import TextLink from '@/components/ui/text-link';
import { formatRequestNumber } from '@/lib/requests';
import { formatTaskNumber, taskPath } from '@/lib/tasks';
import type { RequestTasksView } from '@/server/request-tasks';

import { TaskStatusBadge } from '../../_tasks/task-badges';
import { unlinkTaskFromRequestAction } from './task-actions';
import { LinkTaskToRequestDialog, TurnIntoTaskMenu } from './task-controls';

/** The number the dialog's hint gives as an example of what to type: a task's. */
const EXAMPLE_TASK_NUMBER = 12;

/**
 * The Tasks card: to whoever may link a task always (with a line saying
 * there are none yet), to everyone else only once the request has linked
 * tasks they see. A request with as many tasks as it may have, counting
 * those in projects the reader doesn't see, says so without a number
 * instead of offering another (decision 0090).
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.prefix - The request numbers' prefix.
 * @param props.view - Its tasks, as its reader sees them (`tasksOfRequestPage`).
 * @returns The card, or nothing.
 */
export default async function RequestTasks({
  request,
  prefix,
  view,
}: {
  request: number;
  prefix: string;
  view: RequestTasksView;
}) {
  const { tasks, projects, full } = view;
  const links = projects.length > 0;
  if (tasks.length === 0 && !links) {
    return null;
  }
  const t = await getTranslations('requests.tasks');
  const [first] = projects;
  return (
    <Card
      id="tasks"
      title={t('title')}
      actions={
        first && !full ? (
          <>
            <LinkTaskToRequestDialog
              request={request}
              example={formatTaskNumber(first.key, EXAMPLE_TASK_NUMBER)}
            />
            <TurnIntoTaskMenu request={formatRequestNumber(prefix, request)} projects={projects} />
          </>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="flex flex-col" aria-label={t('listLabel')}>
            {tasks.map((task) => (
              <li
                key={task.reference}
                className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-border py-2 first:border-t-0 first:pt-0"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-sm wrap-anywhere text-foreground">
                    <TextLink href={taskPath(task.reference)} className="font-mono">
                      {task.reference}
                    </TextLink>{' '}
                    {task.title}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs wrap-anywhere text-muted-foreground">
                    <span>{task.project}</span>
                    <TaskStatusBadge status={task.status} wrap />
                  </p>
                </div>
                {task.mayRemove && (
                  <RowAction
                    action={unlinkTaskFromRequestAction}
                    fields={{ request: String(request), task: task.reference }}
                    label={t('remove')}
                    ariaLabel={t('removeLabel', { reference: task.reference })}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {links && full && <p className="text-sm text-muted-foreground">{t('full')}</p>}
      </div>
    </Card>
  );
}
