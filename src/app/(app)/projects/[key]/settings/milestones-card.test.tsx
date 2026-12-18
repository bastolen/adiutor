/**
 * @file Tests for the Milestones card of a project's Settings: its rows,
 * the buttons only for those who may change them now (only the list for
 * anyone else, as in an archived project), the empty state and the question
 * before a milestone is closed.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MilestoneView } from '@/server/projects';

import { closeMilestoneAction } from './milestone-actions';
import MilestonesCard from './milestones-card';

vi.mock('./milestone-actions', () => ({
  addMilestoneAction: vi.fn(),
  changeMilestoneAction: vi.fn(),
  closeMilestoneAction: vi.fn(),
  reopenMilestoneAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(closeMilestoneAction).mockReset();
});

/** The project the card is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch' };

/** An open milestone with a day and a line, an open one with neither, and a closed one. */
const MILESTONES: MilestoneView[] = [
  {
    id: 'milestone-1',
    name: 'Beta',
    description: 'Ready for the first companies',
    dueOn: '2026-03-15',
    closedAt: null,
  },
  { id: 'milestone-2', name: 'Launch', description: '', dueOn: null, closedAt: null },
  {
    id: 'milestone-3',
    name: 'Kick-off',
    description: '',
    dueOn: '2026-01-05',
    closedAt: new Date('2026-01-06T10:00:00Z'),
  },
];

describe('MilestonesCard', () => {
  it('lists the milestones with their due day, description and whether they are open', () => {
    render(<MilestonesCard project={PROJECT} milestones={MILESTONES} changes />);

    const card = screen.getByRole('region', { name: 'Milestones' });
    expect(card).toHaveAttribute('id', 'milestones');
    const items = within(card).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Beta');
    expect(items[0]).toHaveTextContent('Open');
    expect(items[0]).toHaveTextContent('Due Sun, Mar 15, 2026');
    expect(within(items[0] ?? card).getByText(/Due/).tagName).toBe('TIME');
    expect(items[0]).toHaveTextContent('Ready for the first companies');
    expect(items[1]).toHaveTextContent('No due date');
    expect(items[2]).toHaveTextContent('Closed');
  });

  it('offers Edit for every milestone, Close for an open one and Reopen for a closed one', () => {
    render(<MilestonesCard project={PROJECT} milestones={MILESTONES} changes />);

    expect(screen.getByRole('button', { name: 'Add milestone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Kick-off' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close Beta' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close Kick-off' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reopen Kick-off' })).toBeInTheDocument();
  });

  it('only lists them, without a button, for a reader who may not change them (an archived project)', () => {
    render(<MilestonesCard project={PROJECT} milestones={MILESTONES} changes={false} />);

    const card = screen.getByRole('region', { name: 'Milestones' });
    expect(within(card).getAllByRole('listitem')).toHaveLength(3);
    expect(within(card).getByText('Beta')).toBeInTheDocument();
    expect(within(card).getByText('Closed')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says there are none, without Add milestone, for a reader who may not change them', () => {
    render(<MilestonesCard project={PROJECT} milestones={[]} changes={false} />);

    expect(screen.getByText('No milestones yet')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says there are none yet, with Add milestone still there', () => {
    render(<MilestonesCard project={PROJECT} milestones={[]} changes />);

    const card = screen.getByRole('region', { name: 'Milestones' });
    expect(within(card).getByText('No milestones yet')).toBeInTheDocument();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add milestone' })).toBeInTheDocument();
  });

  it('asks before closing, and closes only once confirmed', async () => {
    vi.mocked(closeMilestoneAction).mockResolvedValue({ ok: true, message: '“Beta” closed.' });
    const user = userEvent.setup();
    render(<MilestonesCard project={PROJECT} milestones={MILESTONES} changes />);

    await user.click(screen.getByRole('button', { name: 'Close Beta' }));
    expect(await screen.findByText('Close Beta?')).toBeInTheDocument();
    expect(closeMilestoneAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Close milestone' }));

    await waitFor(() => expect(closeMilestoneAction).toHaveBeenCalledOnce());
    const sent = Object.fromEntries(vi.mocked(closeMilestoneAction).mock.calls[0]?.[1] ?? []);
    expect(sent).toEqual({ project: 'WR', milestone: 'milestone-1' });
  });
});
