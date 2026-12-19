/**
 * @file Tests for the Overview's Milestones card: each open milestone's link
 * to its tasks, its progress and Past due (only on an open milestone whose
 * day has gone), "No tasks yet" without tasks, the closed ones folded away
 * and "and N more", and a project without a milestone: a note with a link
 * to add one for whoever may edit it, and no card for anyone else.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { ProjectPermission } from '@/lib/authz/projects';
import translator from '@/lib/i18n/translator';
import type { ProjectOverview, ProjectOverviewMilestone } from '@/server/tasks';

import MilestonesCard from './milestones-card';
import tasksLinkFor from './overview-links';

/** The links of the project "WR". */
const tasksLink = tasksLinkFor('WR', translator('en-US', 'tables'));

/** Today, as the tests' time zone has it. */
const NOW = new Date();

/**
 * A milestone with its counts.
 *
 * @param values - What differs from an open milestone without a date or tasks.
 * @returns The milestone.
 */
function milestoneOf(values: Partial<ProjectOverviewMilestone>): ProjectOverviewMilestone {
  return {
    id: 'milestone-1',
    name: 'Launch',
    description: '',
    dueOn: null,
    closedAt: null,
    done: 0,
    total: 0,
    cancelled: 0,
    ...values,
  };
}

/**
 * Renders the card.
 *
 * @param milestones - The milestones, as the overview reads them.
 * @param options - What differs from an editor of an active project.
 * @param options.permissions - What the reader may do there.
 * @param options.archived - Whether the project is archived.
 * @param options.signedInAs - Whether the reader is signed in as someone.
 */
async function renderCard(
  milestones: Partial<ProjectOverview['milestones']>,
  {
    permissions = ['project:view', 'project:edit'],
    archived = false,
    signedInAs = false,
  }: { permissions?: ProjectPermission[]; archived?: boolean; signedInAs?: boolean } = {},
) {
  render(
    await MilestonesCard({
      projectKey: 'WR',
      archived,
      permissions: new Set(permissions),
      signedInAs,
      milestones: { open: [], closed: [], closedTotal: 0, ...milestones },
      timeZone: 'UTC',
      tasksLink,
    }),
  );
}

describe('MilestonesCard', () => {
  it('shows an open milestone with a link to its tasks, its progress and Past due', async () => {
    await renderCard({
      open: [
        milestoneOf({
          id: 'm-1',
          name: 'Adiutor Tests Launch',
          description: 'Everything for the first day',
          dueOn: '2000-01-03',
          done: 6,
          total: 10,
        }),
        milestoneOf({
          id: 'm-2',
          name: 'Adiutor Tests Later',
          dueOn: `${NOW.getUTCFullYear() + 1}-01-03`,
        }),
      ],
    });

    const list = screen.getByRole('list', { name: 'Open milestones' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first ?? document.body).getByRole('link')).toHaveAttribute(
      'href',
      '/projects/WR/tasks?milestone=m-1&status=all',
    );
    expect(first).toHaveTextContent('Everything for the first day');
    expect(first).toHaveTextContent('6 of 10 done');
    expect(first).toHaveTextContent('Past due');
    expect(screen.getByTestId('progress-fill')).toHaveStyle({ width: '60%' });
    // A milestone that isn't due yet isn't past due, and without tasks it has no bar.
    expect(second).not.toHaveTextContent('Past due');
    expect(second).toHaveTextContent('No tasks yet');
    expect(screen.getAllByTestId('progress-fill')).toHaveLength(1);
  });

  it('says so when every task of a milestone is cancelled, which is not the same as none', async () => {
    await renderCard({ open: [milestoneOf({ cancelled: 2 })] });

    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent('All its tasks are cancelled');
    expect(item).not.toHaveTextContent('No tasks yet');
    expect(screen.queryByTestId('progress-fill')).not.toBeInTheDocument();
  });

  it('folds the closed milestones away and says how many more there are', async () => {
    const user = userEvent.setup();
    await renderCard({
      open: [milestoneOf({ name: 'Adiutor Tests Launch' })],
      closed: [
        milestoneOf({
          id: 'm-3',
          name: 'Adiutor Tests Beta',
          dueOn: '2000-01-03',
          closedAt: new Date('2000-01-04T10:00:00Z'),
          done: 4,
          total: 4,
        }),
      ],
      closedTotal: 13,
    });

    expect(screen.queryByText('Adiutor Tests Beta')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Closed milestones/ }));
    const closed = screen.getByRole('list', { name: 'Closed milestones' });
    expect(closed).toHaveTextContent('Adiutor Tests Beta');
    expect(closed).toHaveTextContent('4 of 4 done');
    // Closed, so never past due even with a day long gone.
    expect(closed).not.toHaveTextContent('Past due');
    expect(screen.getByText('and 12 more')).toBeInTheDocument();
  });

  it('says there is no open milestone above the closed ones', async () => {
    await renderCard({
      closed: [milestoneOf({ closedAt: new Date('2000-01-04T10:00:00Z') })],
      closedTotal: 1,
    });

    expect(screen.getByText('No open milestones.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Open milestones' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Closed milestones/ })).toBeInTheDocument();
    expect(screen.queryByText(/and \d+ more/)).not.toBeInTheDocument();
  });

  it('offers whoever edits the project a link to add the first milestone', async () => {
    await renderCard({});

    expect(screen.getByText('No milestones yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a milestone' })).toHaveAttribute(
      'href',
      '/projects/WR/settings#milestones',
    );
  });

  it('shows no card without milestones to anyone who cannot add one', async () => {
    await renderCard({}, { permissions: ['project:view'] });
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByText('Milestones')).not.toBeInTheDocument();
  });

  it('shows no card without milestones in an archived project or when signed in as someone', async () => {
    await renderCard({}, { archived: true });
    expect(screen.queryByText('Milestones')).not.toBeInTheDocument();
    await renderCard({}, { signedInAs: true });
    expect(screen.queryByText('Milestones')).not.toBeInTheDocument();
  });
});
