/**
 * @file Tests for the card of tags in Settings.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { TagView } from '@/server/requests';

import TagsCard from './tags-card';

vi.mock('./actions', () => ({
  addTagAction: vi.fn(),
  updateTagAction: vi.fn(),
  archiveTagAction: vi.fn(),
  restoreTagAction: vi.fn(),
}));

/** Two active tags and an archived one, as the service sorts them. */
const TAGS: TagView[] = [
  { key: 'billing', name: 'Billing', tone: 'blue', archived: false },
  { key: 'onboarding', name: 'Onboarding', tone: 'green', archived: false },
  { key: 'old', name: 'Old', tone: 'grey', archived: true },
];

describe('TagsCard', () => {
  it('lists the tags as they show on requests, the archived one marked', () => {
    render(<TagsCard tags={TAGS} />);

    const card = screen.getByRole('region', { name: 'Tags' });
    expect(within(card).getByRole('button', { name: 'Add tag' })).toBeInTheDocument();
    const items = within(card).getByRole('list', { name: 'Tags' }).querySelectorAll(':scope > li');
    expect([...items].map((item) => item.querySelector('p')?.textContent)).toEqual([
      'Billing',
      'Onboarding',
      'OldArchived',
    ]);
    expect(within(card).getByText('Billing').parentElement).toHaveClass('bg-tag-blue-soft');
  });

  it('offers Edit for every tag, Archive for an active one and Restore for an archived one', () => {
    render(<TagsCard tags={TAGS} />);

    expect(screen.getByRole('button', { name: 'Edit Old' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive Billing' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Old' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Old' })).toBeInTheDocument();
  });

  it('says there are none yet, with Add tag still there', () => {
    render(<TagsCard tags={[]} />);

    const card = screen.getByRole('region', { name: 'Tags' });
    expect(within(card).getByText('No tags yet')).toBeInTheDocument();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add tag' })).toBeInTheDocument();
  });
});
