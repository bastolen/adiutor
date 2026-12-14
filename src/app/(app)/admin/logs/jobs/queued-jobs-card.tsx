/**
 * @file The "Queued jobs" card on the Jobs page: every kind of queued job
 * with what it does and how many of its jobs wait or failed, including kinds
 * Adiutor no longer has while their jobs are still there. Staff Admins also
 * pause and resume a kind, and retry or discard all its failed jobs. The
 * registry decides the kinds and their order, so the list neither sorts nor
 * pages; quiet kinds show when asked. Text from `admin.jobs.queued` and `admin.jobs.actions`.
 */
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import ShowMoreList from '@/components/ui/show-more-list';
import cn from '@/lib/cn';
import type { QueuedKindListing } from '@/server/jobs';

import { discardFailedJobsAction, retryFailedJobsAction } from './actions';
import { JobName, PausedBadge, PauseToggle } from './job-parts';

/**
 * A staff Admin's controls for a kind: pause or resume it (only a kind
 * Adiutor still has, and not one that keeps Adiutor secure), and with failed
 * jobs, retry them all (again only a kind Adiutor still has) or discard them
 * all after a confirmation.
 *
 * @param props - Component props.
 * @param props.kind - The kind.
 * @returns The buttons, or nothing when there's nothing to do.
 */
function Controls({ kind }: { kind: QueuedKindListing }) {
  const t = useTranslations('admin.jobs.actions');
  const job = kind.name;
  return (
    <>
      <PauseToggle job={kind} />
      {kind.failed > 0 && kind.known && (
        <RowAction
          messageBelow
          action={retryFailedJobsAction}
          fields={{ kind: job }}
          label={t('retryAll')}
          ariaLabel={t('retryAllLabel', { job })}
        />
      )}
      {kind.failed > 0 && (
        <RowAction
          messageBelow
          action={discardFailedJobsAction}
          fields={{ kind: job }}
          label={t('discardAll')}
          ariaLabel={t('discardAllLabel', { job })}
          variant="danger-subtle"
          confirm={{
            title: t('discardAllConfirm.title', { job }),
            description: t('discardAllConfirm.description', { count: kind.failed }),
            confirmLabel: t('discardAllConfirm.confirm'),
          }}
        />
      )}
    </>
  );
}

/**
 * Props for {@link QueuedJobsCard}.
 */
interface QueuedJobsCardProps {
  /** The kinds of queued job. */
  kinds: QueuedKindListing[];
  /** Whether the viewer may pause, resume, retry and discard (`jobs:manage`). */
  canManage: boolean;
}

/**
 * Makes the failed count stand out, for a kind that has any.
 *
 * @param chunks - The count, in words.
 * @returns It, in red.
 */
function markFailed(chunks: ReactNode) {
  return <span className="font-medium text-danger">{chunks}</span>;
}

/**
 * One kind: its name and what it does, its counts, and its buttons.
 *
 * @param props - Component props.
 * @param props.kind - The kind.
 * @param props.canManage - Whether the viewer may pause, resume, retry and discard.
 */
function KindRow({ kind, canManage }: { kind: QueuedKindListing; canManage: boolean }) {
  const t = useTranslations('admin.jobs.queued');
  const tStatus = useTranslations('admin.jobs.status');
  return (
    <div
      className={cn(
        'grid items-center gap-x-6 gap-y-2 px-6 py-4 text-sm',
        // Fixed widths, so the counts line up from row to row, whatever buttons a row has.
        canManage
          ? 'md:grid-cols-[minmax(0,1fr)_10rem_12rem] xl:grid-cols-[minmax(0,1fr)_10rem_21rem]'
          : 'md:grid-cols-[minmax(0,1fr)_10rem]',
      )}
    >
      <JobName
        name={kind.name}
        badges={
          <>
            {kind.paused && <PausedBadge />}
            {!kind.known && <Badge>{tStatus('noLongerUsed')}</Badge>}
          </>
        }
      />
      <span className="text-muted-foreground tabular-nums md:col-start-2 md:row-start-1">
        {t.rich('counts', {
          waiting: kind.waiting,
          failed: kind.failed,
          mark: kind.failed > 0 ? markFailed : (chunks) => chunks,
        })}
      </span>
      {canManage && (
        <div className="flex flex-wrap gap-2 empty:hidden md:col-start-3 md:row-start-1 md:max-xl:ml-auto md:max-xl:w-fit md:max-xl:flex-col md:max-xl:items-stretch xl:justify-end md:max-xl:[&_[data-button]]:grow">
          <Controls kind={kind} />
        </div>
      )}
    </div>
  );
}

/**
 * The kinds of queued job: the ones with something waiting, failed, paused
 * or left over always show, the quiet ones when asked.
 */
export default function QueuedJobsCard({ kinds, canManage }: QueuedJobsCardProps) {
  const t = useTranslations('admin.jobs.queued');
  const items = kinds.map((kind) => ({
    key: kind.name,
    content: <KindRow kind={kind} canManage={canManage} />,
    always: kind.waiting > 0 || kind.failed > 0 || kind.paused || !kind.known,
  }));
  return (
    <Card id="queued-jobs" title={t('title')} description={t('description')} flush>
      {items.every((item) => !item.always) && (
        <p className="px-6 pb-4 text-sm text-foreground">{t('quiet')}</p>
      )}
      <ShowMoreList
        label={t('caption')}
        moreLabel={t('showAll', { count: kinds.length })}
        items={items}
        divided
      />
    </Card>
  );
}
