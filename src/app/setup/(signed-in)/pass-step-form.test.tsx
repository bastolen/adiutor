/**
 * @file Tests for the buttons under a setup step that can be skipped: what
 * which are there, what each sends, which one is busy, and a refusal.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import PassStepForm from './pass-step-form';

/** Mocked server action. */
const { passStepAction } = vi.hoisted(() => ({ passStepAction: vi.fn() }));

vi.mock('./actions', () => ({ default: passStepAction }));

beforeEach(() => {
  passStepAction.mockReset();
});

describe('PassStepForm', () => {
  it.each([
    ['Continue', 'done'],
    ['Skip for now', 'skipped'],
  ])('offers %s with nothing set, and sends the step as %s', async (name, choice) => {
    const user = userEvent.setup();
    passStepAction.mockResolvedValue({ ok: true });
    render(<PassStepForm step="branding" isSet={false} />);

    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/setup/email');

    await user.click(screen.getByRole('button', { name }));
    const [, formData] = defined(passStepAction.mock.calls[0], 'the call') as [unknown, FormData];
    expect(formData.get('step')).toBe('branding');
    expect(formData.getAll('choice')).toEqual([choice]);
  });

  it('makes only the pressed button busy, which keeps the focus', async () => {
    const user = userEvent.setup();
    const answer = Promise.withResolvers<{ ok: true }>();
    passStepAction.mockReturnValue(answer.promise);
    render(<PassStepForm step="branding" isSet={false} />);

    const skip = screen.getByRole('button', { name: 'Skip for now' });
    await user.click(skip);

    expect(skip).toHaveAttribute('aria-busy', 'true');
    expect(skip).toHaveFocus();
    const go = screen.getByRole('button', { name: 'Continue' });
    expect(go).toBeDisabled();
    expect(go).not.toHaveAttribute('aria-busy');

    await act(async () => answer.resolve({ ok: true }));
  });

  it('only continues once something is set', () => {
    render(<PassStepForm step="email" isSet />);

    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument();
    // The step before the first optional one is the last required one.
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/setup/basics');
  });

  it('says why going on was refused', async () => {
    const user = userEvent.setup();
    passStepAction.mockResolvedValue({ ok: false, message: 'Try again.' });
    render(<PassStepForm step="email" isSet />);

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again.');
  });
});
