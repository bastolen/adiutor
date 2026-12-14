/**
 * @file Tests for the Jobs page's cards: the banner that says what needs
 * attention or that nothing does, the quiet kinds of queued job that show
 * when asked, the short card without failed jobs, and the buttons, which
 * only those who may manage jobs see.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { FAILED_JOBS_TABLE } from '@/lib/tables/tables';
import type {
  FailedJobEntry,
  JobsOverview,
  QueuedKindListing,
  RecurringJobOverview,
} from '@/server/jobs';

import FailedJobsCard from './failed-jobs-card';
import JobsStatus from './jobs-status';
import QueuedJobsCard from './queued-jobs-card';
import RecurringJobsCard from './recurring-jobs-card';

vi.mock('./actions', () => ({
  discardFailedJobsAction: vi.fn(),
  pauseJobAction: vi.fn(),
  resumeJobAction: vi.fn(),
  retryFailedJobsAction: vi.fn(),
  runJobAction: vi.fn(),
}));

/**
 * A scheduled job that's fine.
 *
 * @param overrides - What to change.
 * @returns The job.
 */
function jobWith(overrides: Partial<RecurringJobOverview> = {}): RecurringJobOverview {
  return {
    name: 'retention',
    schedule: '15 3 * * *',
    pausable: true,
    paused: false,
    running: false,
    lastStartedAt: new Date('2026-11-25T03:15:00Z'),
    lastFinishedAt: new Date('2026-11-25T03:15:01Z'),
    lastStatus: 'succeeded',
    consecutiveFailures: 0,
    due: false,
    nextRunAt: new Date('2026-11-26T03:15:00Z'),
    lastErrorReference: null,
    ...overrides,
  };
}

/**
 * A quiet kind of queued job.
 *
 * @param overrides - What to change.
 * @returns The kind.
 */
function kindWith(overrides: Partial<QueuedKindListing> = {}): QueuedKindListing {
  return {
    name: 'request-update',
    known: true,
    pausable: true,
    paused: false,
    waiting: 0,
    failed: 0,
    ...overrides,
  };
}

/**
 * The jobs at a glance, with nothing wrong.
 *
 * @param overrides - What to change.
 * @returns The overview.
 */
function overviewWith(overrides: Partial<JobsOverview> = {}): JobsOverview {
  return {
    recurring: [jobWith()],
    queued: [kindWith()],
    lastTickAt: new Date('2026-11-25T10:00:00Z'),
    tickLate: false,
    ...overrides,
  };
}

describe('JobsStatus', () => {
  it('says all is well, but never while the ticks are late', () => {
    const { container, rerender } = render(<JobsStatus overview={overviewWith()} />);
    expect(screen.getByRole('region', { name: 'Job status' })).toHaveTextContent(
      'Background jobs are running',
    );

    rerender(<JobsStatus overview={overviewWith({ tickLate: true })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists what needs attention, each a link to its card', () => {
    render(
      <JobsStatus
        overview={overviewWith({
          recurring: [
            jobWith({ consecutiveFailures: 3, lastStatus: 'failed' }),
            jobWith({ name: 'attachment-files', consecutiveFailures: 1, paused: true }),
          ],
          queued: [
            kindWith({ failed: 3, paused: true }),
            kindWith({ name: 'security-notice', failed: 1 }),
            kindWith({ name: 'old-kind', known: false, waiting: 1 }),
          ],
          tickLate: true,
        })}
      />,
    );

    const links = within(screen.getByRole('region', { name: 'Job status' })).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['retention: its last 3 runs failed', '#scheduled-jobs'],
      ['attachment-files: its last run failed', '#scheduled-jobs'],
      ['4 queued jobs failed', '#failed-jobs'],
      ['1 scheduled job is paused', '#scheduled-jobs'],
      ['1 kind of queued job is paused', '#queued-jobs'],
      ['1 kind of queued job is no longer used', '#queued-jobs'],
    ]);
  });
});

describe('QueuedJobsCard', () => {
  it('shows the kinds that matter, and the quiet ones in their place when asked', async () => {
    const user = userEvent.setup();
    const kinds = [
      kindWith({ name: 'security-notice', pausable: false }),
      kindWith({ waiting: 3, failed: 2, paused: true }),
      kindWith({ name: 'job-failing' }),
      kindWith({ name: 'old-kind', known: false, pausable: false, failed: 1 }),
    ];
    const { rerender } = render(<QueuedJobsCard kinds={kinds} canManage />);
    const list = screen.getByRole('list', { name: 'Kinds of queued job' });

    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveTextContent('3 waiting, 2 failed');
    expect(list).toHaveTextContent('No longer used');
    expect(screen.queryByText('Nothing is waiting.')).not.toBeInTheDocument();
    // No tick runs a kind that's no longer used, so its jobs can't be retried.
    expect(screen.queryByRole('button', { name: 'Retry failed old-kind jobs' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Discard failed old-kind jobs' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Show all 4 kinds' }));
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('security-notice');

    // Pausing one while the list is open leaves it where it is.
    screen.getByRole('button', { name: 'Pause job-failing' }).focus();
    rerender(
      <QueuedJobsCard
        kinds={kinds.map((kind) =>
          kind.name === 'job-failing' ? { ...kind, paused: true } : kind,
        )}
        canManage
      />,
    );
    expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent('job-failingPaused');
  });

  it('says nothing is waiting when every kind is quiet', () => {
    render(<QueuedJobsCard kinds={[kindWith()]} canManage />);

    expect(screen.getByText('Nothing is waiting.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Show all/ })).toBeInTheDocument();
  });
});

describe('what a Manager sees', () => {
  /** The failed jobs' links in the table's default state. */
  const table = createPageUrl('/admin/logs/jobs', {}, translator('en-US', 'tables')).table(
    FAILED_JOBS_TABLE,
    { sort: 'time', dir: 'desc', page: 1, size: 25 },
  );
  /** A job that was given up. */
  const failedJob: FailedJobEntry = {
    id: 'j1',
    kind: 'request-update',
    known: true,
    attempts: 5,
    queuedAt: new Date('2026-11-25T09:00:00Z'),
    failedAt: new Date('2026-11-25T10:00:00Z'),
    errorReference: '7KQ2-M9XD',
  };

  it.each([
    [true, 7],
    [false, 0],
  ])('has the buttons only for who may manage jobs (%s)', (canManage, buttons) => {
    render(
      <>
        <FailedJobsCard
          jobs={{ items: [failedJob], total: 1, page: 1, size: 25 }}
          table={table}
          canLookUp={false}
          canManage={canManage}
        />
        <RecurringJobsCard
          jobs={[jobWith()]}
          lastTickAt={null}
          canLookUp={false}
          canManage={canManage}
        />
        <QueuedJobsCard kinds={[kindWith({ failed: 1 })]} canManage={canManage} />
      </>,
    );

    expect(
      screen.queryAllByRole('button', { name: /^(Run|Pause|Resume|Retry|Discard)/ }),
    ).toHaveLength(buttons);
    expect(screen.queryAllByRole('columnheader', { name: 'Actions' })).toHaveLength(
      canManage ? 2 : 0,
    );
  });

  it('is one line without failed jobs', () => {
    render(
      <FailedJobsCard
        jobs={{ items: [], total: 0, page: 1, size: 25 }}
        table={table}
        canLookUp={false}
        canManage
      />,
    );

    expect(screen.getByRole('region', { name: 'Failed queued jobs' })).toHaveTextContent(
      'No failed jobs.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
