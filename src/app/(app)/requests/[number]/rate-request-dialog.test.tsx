/**
 * @file Tests for the "Rate this request" dialog on a request's page
 * (decision 0078): the stars as radio buttons, the comment, what it sends,
 * the rating it already has, and a refusal shown inside the dialog.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { rateRequestAction } from './actions';
import RateRequestDialog from './rate-request-dialog';

vi.mock('./actions', () => ({ rateRequestAction: vi.fn() }));

afterEach(() => {
  vi.mocked(rateRequestAction).mockReset();
});

describe('RateRequestDialog', () => {
  it('sends the stars chosen by keyboard and the comment', async () => {
    const user = userEvent.setup();
    vi.mocked(rateRequestAction).mockResolvedValue({ ok: true, message: 'Rating saved.' });
    render(<RateRequestDialog request={142} />);

    await user.click(screen.getByRole('button', { name: 'Rate this request' }));
    const dialog = screen.getByRole('dialog', { name: 'Rate this request' });
    expect(dialog).toHaveTextContent('How did it go?');
    const group = screen.getByRole('group', { name: 'Stars' });
    expect(
      Array.from(group.querySelectorAll('input[type="radio"]'), (radio) =>
        radio.getAttribute('value'),
      ),
    ).toEqual(['5', '4', '3', '2', '1']);
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked();
    }
    await user.click(screen.getByRole('radio', { name: '5 stars' }));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: '4 stars' })).toBeChecked();
    const comment = screen.getByRole('textbox', { name: 'Comment' });
    expect(comment).toHaveAccessibleDescription('Optional. At most 1,000 characters.');
    expect(comment).toHaveAttribute('maxLength', '1000');
    await user.type(comment, 'Quick and clear.');
    await user.click(screen.getByRole('button', { name: 'Send rating' }));

    const [, data] = defined(vi.mocked(rateRequestAction).mock.calls.at(-1), 'the last call');
    expect(Object.fromEntries(data)).toEqual({
      request: '142',
      stars: '4',
      comment: 'Quick and clear.',
    });
  });

  it('starts from the rating it has, to change it', async () => {
    const user = userEvent.setup();
    render(<RateRequestDialog request={142} current={{ stars: 2, comment: 'Took a while.' }} />);

    await user.click(screen.getByRole('button', { name: 'Change rating' }));

    expect(screen.getByRole('radio', { name: '2 stars' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Comment' })).toHaveValue('Took a while.');
  });

  it('opens by itself with the stars clicked in the email, and takes them out of the address', async () => {
    window.history.replaceState(null, '', '/requests/142?rate=3#request-rating');
    render(<RateRequestDialog request={142} arrivedWith={3} />);

    expect(await screen.findByRole('dialog', { name: 'Rate this request' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '3 stars' })).toBeChecked();
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      '/requests/142#request-rating',
    );
    expect(vi.mocked(rateRequestAction)).not.toHaveBeenCalled();
  });

  it('starts from a rating already given, whatever stars a link chose', async () => {
    window.history.replaceState(null, '', '/requests/142?rate=1#request-rating');
    render(
      <RateRequestDialog request={142} current={{ stars: 5, comment: null }} arrivedWith={1} />,
    );

    expect(await screen.findByRole('dialog', { name: 'Rate this request' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '5 stars' })).toBeChecked();
  });

  it('shows a refusal inside the dialog', async () => {
    const user = userEvent.setup();
    vi.mocked(rateRequestAction).mockResolvedValue({
      ok: false,
      message: 'This request isn’t done by now, so it can’t be rated.',
    });
    render(<RateRequestDialog request={142} />);

    await user.click(screen.getByRole('button', { name: 'Rate this request' }));
    await user.click(screen.getByRole('radio', { name: '1 star' }));
    await user.click(screen.getByRole('button', { name: 'Send rating' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('isn’t done by now');
    expect(screen.getByRole('dialog', { name: 'Rate this request' })).toBeInTheDocument();
  });
});
