/**
 * @file Tests for the Labels card of a project's Settings: its badges, the
 * buttons only for those who may change them now (only the list for anyone
 * else, as in an archived project), the empty state and the question before
 * a label is archived.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LabelView } from '@/server/projects';

import { archiveLabelAction } from './label-actions';
import LabelsCard from './labels-card';

vi.mock('./label-actions', () => ({
  addLabelAction: vi.fn(),
  changeLabelAction: vi.fn(),
  archiveLabelAction: vi.fn(),
  restoreLabelAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(archiveLabelAction).mockReset();
});

/** The project the card is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch' };

/** Two labels in use and an archived one, as the service sorts them. */
const LABELS: LabelView[] = [
  { key: 'bug', name: 'Bug', tone: 'red', archived: false },
  { key: 'design', name: 'Design', tone: 'purple', archived: false },
  { key: 'old', name: 'Old', tone: 'grey', archived: true },
];

describe('LabelsCard', () => {
  it('lists the labels as badges of their tone, the archived one marked', () => {
    render(<LabelsCard project={PROJECT} labels={LABELS} changes />);

    const card = screen.getByRole('region', { name: 'Labels' });
    expect(card).toHaveAttribute('id', 'labels');
    const items = within(card)
      .getByRole('list', { name: 'Labels' })
      .querySelectorAll(':scope > li');
    expect([...items].map((item) => item.querySelector('p')?.textContent)).toEqual([
      'Bug',
      'Design',
      'OldArchived',
    ]);
    expect(within(card).getByText('Bug').parentElement).toHaveClass('bg-tag-red-soft');
  });

  it('offers Edit for every label, Archive for one in use and Restore for an archived one', () => {
    render(<LabelsCard project={PROJECT} labels={LABELS} changes />);

    expect(screen.getByRole('button', { name: 'Add label' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Old' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive Bug' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Old' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Old' })).toBeInTheDocument();
  });

  it('only lists them, without a button, for a reader who may not change them (an archived project)', () => {
    render(<LabelsCard project={PROJECT} labels={LABELS} changes={false} />);

    const list = screen.getByRole('list', { name: 'Labels' });
    expect(list.querySelectorAll(':scope > li')).toHaveLength(3);
    expect(within(list).getByText('Bug')).toBeInTheDocument();
    expect(within(list).getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says there are none, without Add label, for a reader who may not change them', () => {
    render(<LabelsCard project={PROJECT} labels={[]} changes={false} />);

    expect(screen.getByText('No labels yet')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says there are none yet, with Add label still there', () => {
    render(<LabelsCard project={PROJECT} labels={[]} changes />);

    const card = screen.getByRole('region', { name: 'Labels' });
    expect(within(card).getByText('No labels yet')).toBeInTheDocument();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add label' })).toBeInTheDocument();
  });

  it('asks before archiving, and archives only once confirmed', async () => {
    vi.mocked(archiveLabelAction).mockResolvedValue({ ok: true, message: '“Bug” archived.' });
    const user = userEvent.setup();
    render(<LabelsCard project={PROJECT} labels={LABELS} changes />);

    await user.click(screen.getByRole('button', { name: 'Archive Bug' }));
    expect(await screen.findByText('Archive Bug?')).toBeInTheDocument();
    expect(archiveLabelAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Archive label' }));

    await waitFor(() => expect(archiveLabelAction).toHaveBeenCalledOnce());
    const sent = Object.fromEntries(vi.mocked(archiveLabelAction).mock.calls[0]?.[1] ?? []);
    expect(sent).toEqual({ project: 'WR', label: 'bug' });
  });
});
