/**
 * @file Tests for the dashboard's "Finish setting up": it names the steps
 * left and links to the next one, Dismiss hides it at once and says where the
 * guide stays, and a dismissal that can't be saved brings it back.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/toast';

import { dismissSetupNoticeAction } from './actions';
import SetupNotice from './setup-notice';

vi.mock('./actions', () => ({ dismissSetupNoticeAction: vi.fn() }));

afterEach(() => {
  vi.mocked(dismissSetupNoticeAction).mockReset();
});

/**
 * Renders the banner with the toasts it may raise.
 *
 * @param left - The steps left.
 */
function renderNotice(left: Parameters<typeof SetupNotice>[0]['left'] = ['security', 'basics']) {
  render(
    <>
      <SetupNotice left={left} href="/setup/security" />
      <Toaster />
    </>,
  );
}

describe('SetupNotice', () => {
  it('names the steps left and links to the next one', () => {
    renderNotice();

    expect(screen.getByRole('region', { name: 'Setup' })).toHaveTextContent(
      '2 steps left: Two-step verification and Basics.',
    );
    expect(screen.getByRole('link', { name: 'Continue setup' })).toHaveAttribute(
      'href',
      '/setup/security',
    );
  });

  it('words one step left as one', () => {
    renderNotice(['basics']);

    expect(screen.getByRole('region', { name: 'Setup' })).toHaveTextContent('1 step left: Basics.');
  });

  it('hides at once on Dismiss, saves it and says where the guide stays', async () => {
    vi.mocked(dismissSetupNoticeAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderNotice();

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(screen.queryByRole('region', { name: 'Setup' })).not.toBeInTheDocument();
    expect(dismissSetupNoticeAction).toHaveBeenCalledOnce();
    expect(
      await screen.findByText('Hidden. Open the setup guide from Settings whenever you like.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['is refused', () => Promise.resolve({ ok: false, message: 'Not now.' } as const), 'Not now.'],
    [
      'fails',
      () => Promise.reject(new Error('offline')),
      "The notice couldn't be hidden. Try again in a moment.",
    ],
  ])('comes back with the reason when the dismissal %s', async (_, answer, message) => {
    vi.mocked(dismissSetupNoticeAction).mockImplementation(answer);
    const user = userEvent.setup();
    renderNotice();

    await user.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(await screen.findByRole('region', { name: 'Setup' })).toBeInTheDocument();
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
  });
});
