/**
 * @file Tests for the link to a card on the same page: focus goes to the
 * card's heading, and the link names the card's anchor for a new tab.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import Card from './card';
import CardLink from './card-link';

it('moves focus to the card’s heading', async () => {
  // jsdom lays nothing out: every element counts as shown, and scrolling does nothing.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView = vi.fn();
  const user = userEvent.setup();
  render(
    <>
      <CardLink card="queued-jobs">2 jobs are paused</CardLink>
      <Card id="queued-jobs" title="Queued jobs" />
    </>,
  );
  const link = screen.getByRole('link', { name: '2 jobs are paused' });
  expect(link).toHaveAttribute('href', '#queued-jobs');

  await user.click(link);

  expect(screen.getByRole('heading', { name: 'Queued jobs' })).toHaveFocus();
});
