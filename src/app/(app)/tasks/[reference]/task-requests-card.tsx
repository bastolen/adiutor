/**
 * @file The Requests card of a task's page (decision 0090), under its
 * details: the requests linked to the task that its reader may read, each
 * by its number (a link to its page), its title, its status in the reader's
 * words and, for the staff, its company (or "Internal"). The staff who work
 * on requests and on the project link a request in a dialog and remove a
 * link. Its text comes from `tasks.detail.requests`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import TextLink from '@/components/ui/text-link';
import { MAX_REQUESTS_PER_TASK } from '@/lib/input-rules';
import { formatRequestNumber, requestPath } from '@/lib/requests';
import type { TaskRequestsView } from '@/server/request-tasks';

import { StatusBadge } from '../../_requests/request-badges';
import { unlinkRequestAction } from './link-actions';
import { LinkRequestDialog } from './link-dialogs';

/** The number the dialog's hint gives as an example of what to type: a request's. */
export const EXAMPLE_REQUEST_NUMBER = 142;

/**
 * The Requests card: to whoever may link a request always (with a line
 * saying there are none yet), to everyone else only once the task has
 * linked requests they may read.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.view - The task's requests, as its reader sees them (`requestsOfTask`).
 * @returns The card, or nothing.
 */
export default function TaskRequestsCard({ task, view }: { task: string; view: TaskRequestsView }) {
  const t = useTranslations('tasks.detail.requests');
  const { requests, prefix, staff, mayLink } = view;
  if (requests.length === 0 && !mayLink) {
    return null;
  }
  const full = requests.length >= MAX_REQUESTS_PER_TASK;
  return (
    <Card
      id="requests"
      title={t('title')}
      actions={
        mayLink && !full ? (
          <LinkRequestDialog
            task={task}
            example={formatRequestNumber(prefix, EXAMPLE_REQUEST_NUMBER)}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="flex flex-col" aria-label={t('listLabel')}>
            {requests.map((linked) => {
              const reference = formatRequestNumber(prefix, linked.number);
              return (
                <li
                  key={linked.number}
                  className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-border py-2 first:border-t-0 first:pt-0"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-sm wrap-anywhere text-foreground">
                      <TextLink href={requestPath(reference)}>{reference}</TextLink> {linked.title}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs wrap-anywhere text-muted-foreground">
                      {staff && <span>{linked.company ?? t('internal')}</span>}
                      <StatusBadge status={linked.status} audience={linked.audience} />
                    </p>
                  </div>
                  {linked.mayRemove && (
                    <RowAction
                      action={unlinkRequestAction}
                      fields={{ task, request: String(linked.number) }}
                      label={t('remove')}
                      ariaLabel={t('removeLabel', { reference })}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {mayLink && full && (
          <p className="text-sm text-muted-foreground">
            {t('full', { maximum: MAX_REQUESTS_PER_TASK })}
          </p>
        )}
      </div>
    </Card>
  );
}
