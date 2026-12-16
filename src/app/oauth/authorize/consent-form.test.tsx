/**
 * @file Tests for the consent page's form (decision 0086): it sends the
 * request's parameters and the lifetime chosen, opens the app's address once
 * allowed and stays busy, shows a refusal inline, and offers only Cancel,
 * straight back to the app, while a staff member is signed in as the person.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import ConsentForm from './consent-form';

/** The mocked server action and page load. */
const { allowAppAction, openApp } = vi.hoisted(() => ({
  allowAppAction: vi.fn(),
  openApp: vi.fn(),
}));

vi.mock('./actions', () => ({ allowAppAction }));
vi.mock('./open-app', () => ({ default: openApp }));

/** The request's parameters, as the page passes them. */
const FIELDS: [string, string][] = [
  ['response_type', 'code'],
  ['client_id', 'app-id'],
  ['redirect_uri', 'http://127.0.0.1:51234/callback'],
  ['code_challenge', 'challenge'],
];

/** Where Cancel goes. */
const DENY_URL = 'http://127.0.0.1:51234/callback?error=access_denied';

/**
 * The form data the action was called with.
 *
 * @returns Its fields.
 */
function sentFields() {
  const formData = defined(allowAppAction.mock.calls[0], 'the first call')[1] as FormData;
  return Object.fromEntries(formData);
}

describe('ConsentForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the request and the lifetime chosen, then opens the app, staying busy', async () => {
    const user = userEvent.setup();
    allowAppAction.mockResolvedValue({
      ok: true,
      data: { url: 'http://127.0.0.1:51234/cb?code=x' },
    });
    render(<ConsentForm fields={FIELDS} denyUrl={DENY_URL} mayAllow />);

    await user.click(screen.getByRole('combobox', { name: 'Stays connected' }));
    await user.click(await screen.findByRole('option', { name: 'Until you disconnect it' }));
    await user.click(screen.getByRole('button', { name: 'Allow' }));

    await vi.waitFor(() =>
      expect(openApp).toHaveBeenCalledWith('http://127.0.0.1:51234/cb?code=x'),
    );
    expect(sentFields()).toEqual({ ...Object.fromEntries(FIELDS), lifetime: 'none' });
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveAttribute('aria-busy', 'true');
  });

  it('lasts 90 days unless the person chooses otherwise', async () => {
    const user = userEvent.setup();
    allowAppAction.mockResolvedValue({ ok: false, message: 'Too many apps.' });
    render(<ConsentForm fields={FIELDS} denyUrl={DENY_URL} mayAllow />);

    await user.click(screen.getByRole('button', { name: 'Allow' }));

    await vi.waitFor(() => expect(allowAppAction).toHaveBeenCalled());
    expect(sentFields()).toMatchObject({ lifetime: '90' });
    expect(await screen.findByText('Too many apps.')).toBeInTheDocument();
    expect(openApp).not.toHaveBeenCalled();
  });

  it('goes straight back to the app on Cancel', () => {
    render(<ConsentForm fields={FIELDS} denyUrl={DENY_URL} mayAllow />);

    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', DENY_URL);
  });

  it('offers only Cancel while a staff member is signed in as the person', () => {
    render(<ConsentForm fields={FIELDS} denyUrl={DENY_URL} mayAllow={false} />);

    expect(screen.queryByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toBeInTheDocument();
  });
});
