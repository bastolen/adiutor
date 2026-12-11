/**
 * @file Tests for the button on a held mail's page: it sends the token, and
 * for a new request the company (the only one, or the one chosen), for a
 * reply none; a refusal is said inline and keeps the button.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import HeldMailForm from './held-mail-form';

/** The mocked server action. */
const { confirmHeldMailAction } = vi.hoisted(() => ({ confirmHeldMailAction: vi.fn() }));

vi.mock('./actions', () => ({ confirmHeldMailAction }));

/** Two companies the mail can be raised in. */
const COMPANIES = [
  { id: 'first-id', name: 'Adiutor Tests', slug: 'adiutor-tests' },
  { id: 'second-id', name: 'Adiutor Tests Paging', slug: 'adiutor-tests-paging' },
];

/**
 * The form data the action was called with.
 *
 * @returns Its fields.
 */
function sentFields() {
  const formData = defined(confirmHeldMailAction.mock.calls[0], 'the first call')[1] as FormData;
  return Object.fromEntries(formData);
}

describe('HeldMailForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the only company without offering a choice', async () => {
    const user = userEvent.setup();
    confirmHeldMailAction.mockResolvedValue({ ok: true });
    render(<HeldMailForm token="link-token" kind="request" companies={COMPANIES.slice(0, 1)} />);

    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Raise the request' }));

    await vi.waitFor(() => expect(confirmHeldMailAction).toHaveBeenCalled());
    expect(sentFields()).toEqual({ token: 'link-token', company: 'first-id' });
  });

  it('sends the company chosen when there’s more than one', async () => {
    const user = userEvent.setup();
    confirmHeldMailAction.mockResolvedValue({ ok: true });
    render(<HeldMailForm token="link-token" kind="request" companies={COMPANIES} />);

    await user.click(screen.getByRole('combobox', { name: 'Company' }));
    await user.click(await screen.findByRole('option', { name: 'Adiutor Tests Paging' }));
    await user.click(screen.getByRole('button', { name: 'Raise the request' }));

    await vi.waitFor(() => expect(confirmHeldMailAction).toHaveBeenCalled());
    expect(sentFields()).toEqual({ token: 'link-token', company: 'second-id' });
  });

  it('tells apart companies of the same name by their URL names', async () => {
    const user = userEvent.setup();
    render(
      <HeldMailForm
        token="link-token"
        kind="request"
        companies={[
          { id: 'first-id', name: 'Adiutor Tests', slug: 'adiutor-tests' },
          { id: 'second-id', name: 'Adiutor Tests', slug: 'adiutor-tests-2' },
        ]}
      />,
    );

    await user.click(screen.getByRole('combobox', { name: 'Company' }));

    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'Adiutor Tests (adiutor-tests)',
      'Adiutor Tests (adiutor-tests-2)',
    ]);
  });

  it('sends only the token for a reply, without a choice of company', async () => {
    const user = userEvent.setup();
    confirmHeldMailAction.mockResolvedValue({ ok: true });
    render(<HeldMailForm token="link-token" kind="reply" />);

    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise the request' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add the reply' }));

    await vi.waitFor(() => expect(confirmHeldMailAction).toHaveBeenCalled());
    expect(sentFields()).toEqual({ token: 'link-token' });
  });

  it('says why it couldn’t add the reply, and keeps the button', async () => {
    const user = userEvent.setup();
    confirmHeldMailAction.mockResolvedValue({
      ok: false,
      message: 'Too many attempts. Try again in 3 minutes.',
    });
    render(<HeldMailForm token="link-token" kind="reply" />);

    await user.click(screen.getByRole('button', { name: 'Add the reply' }));

    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent('Too many attempts. Try again in 3 minutes.');
    expect(screen.getByRole('button', { name: 'Add the reply' })).toBeInTheDocument();
  });

  it('says why it couldn’t raise the mail, and keeps the button', async () => {
    const user = userEvent.setup();
    confirmHeldMailAction.mockResolvedValue({
      ok: false,
      message: 'Choose the company to raise the request in.',
    });
    render(<HeldMailForm token="link-token" kind="request" companies={COMPANIES} />);

    await user.click(screen.getByRole('button', { name: 'Raise the request' }));

    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent('Choose the company to raise the request in.');
    expect(screen.getByRole('button', { name: 'Raise the request' })).toBeInTheDocument();
  });
});
