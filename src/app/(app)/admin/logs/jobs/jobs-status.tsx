/**
 * @file The top of the Jobs page: whether anything needs attention (failing
 * scheduled jobs, failed queued jobs, paused jobs and leftovers of a kind
 * that's no longer used), each a link to its card, or that all is well. Text
 * from `admin.jobs.overview`.
 */
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Banner from '@/components/ui/banner';
import CardLink from '@/components/ui/card-link';
import type { JobsOverview } from '@/server/jobs';

/** The anchors of the cards it links to (the failed jobs' is `FAILED_JOBS_TABLE`'s section). */
const CARDS = {
  scheduled: 'scheduled-jobs',
  queued: 'queued-jobs',
  failed: 'failed-jobs',
} as const;

/** One thing that needs attention. */
interface Concern {
  /** Tells it apart in the list. */
  key: string;
  /** The anchor of the card that shows it. */
  card: (typeof CARDS)[keyof typeof CARDS];
  /** What it is, e.g. "4 queued jobs failed". */
  text: string;
}

/**
 * What needs attention, failures first and in red, or that nothing does.
 * While the ticks look stopped it never says all is well: the warning about
 * them is above it.
 *
 * @param props - Component props.
 * @param props.overview - The jobs and the ticks.
 * @returns The banner, or nothing while only the ticks need attention.
 */
export default function JobsStatus({ overview }: { overview: JobsOverview }) {
  const t = useTranslations('admin.jobs.overview');
  const { recurring, queued } = overview;
  const failed = queued.reduce((sum, kind) => sum + kind.failed, 0);
  const pausedJobs = recurring.filter((job) => job.paused).length;
  const pausedKinds = queued.filter((kind) => kind.paused).length;
  const unused = queued.filter((kind) => !kind.known).length;

  const failures: Concern[] = [
    ...recurring
      .filter((job) => job.consecutiveFailures > 0)
      .map((job) => ({
        key: job.name,
        card: CARDS.scheduled,
        text: t('failing', { job: job.name, count: job.consecutiveFailures }),
      })),
    ...(failed > 0
      ? [{ key: 'failed', card: CARDS.failed, text: t('failed', { count: failed }) }]
      : []),
  ];
  const concerns: Concern[] = [
    ...failures,
    ...(pausedJobs > 0
      ? [{ key: 'jobs', card: CARDS.scheduled, text: t('pausedJobs', { count: pausedJobs }) }]
      : []),
    ...(pausedKinds > 0
      ? [{ key: 'kinds', card: CARDS.queued, text: t('pausedKinds', { count: pausedKinds }) }]
      : []),
    ...(unused > 0
      ? [{ key: 'unused', card: CARDS.queued, text: t('unused', { count: unused }) }]
      : []),
  ];

  if (concerns.length === 0) {
    return overview.tickLate ? null : (
      <Banner
        label={t('label')}
        icon={CircleCheck}
        tone="success"
        title={t('wellTitle')}
        description={t('wellDescription')}
      />
    );
  }
  return (
    <Banner
      label={t('label')}
      icon={TriangleAlert}
      tone={failures.length > 0 ? 'danger' : 'warning'}
      title={t('title')}
    >
      <ul className="flex flex-col items-start gap-1 pt-1 text-sm wrap-anywhere">
        {concerns.map(({ key, card, text }) => (
          <li key={key}>
            <CardLink card={card}>{text}</CardLink>
          </li>
        ))}
      </ul>
    </Banner>
  );
}
