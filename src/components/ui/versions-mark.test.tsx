/**
 * @file Tests for the mark that says something was changed: a word with
 * when on hover, or, with the earlier versions, a button that opens them in
 * a dialog and gets focus back when it closes.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import VersionsMark from './versions-mark';

/** The mark's words. */
const WORDS = {
  mark: 'Changed',
  when: 'Changed 3 Dec 2026, 14:05',
  title: 'Changes to this bundle',
  description: 'How this bundle was added and each change since, newest first.',
};

describe('VersionsMark', () => {
  it('is a word with when on hover without the earlier versions', () => {
    render(<VersionsMark {...WORDS} />);

    expect(screen.getByText('Changed')).toHaveAttribute('title', WORDS.when);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the earlier versions in a dialog, and gives focus back when it closes', async () => {
    const user = userEvent.setup();
    render(<VersionsMark {...WORDS} versions={<p>10 h from 1 Nov 2026</p>} />);

    const button = screen.getByRole('button', { name: 'Changed' });
    expect(button).toHaveAttribute('title', WORDS.when);
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: WORDS.title });
    expect(dialog).toHaveAccessibleDescription(WORDS.description);
    expect(dialog).toHaveTextContent('10 h from 1 Nov 2026');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('opens them in a wide dialog when told to', async () => {
    const user = userEvent.setup();
    render(<VersionsMark {...WORDS} versions={<p>Earlier text</p>} size="wide" />);

    await user.click(screen.getByRole('button', { name: 'Changed' }));
    expect(screen.getByRole('dialog', { name: WORDS.title })).toHaveClass('max-w-3xl');
  });
});
