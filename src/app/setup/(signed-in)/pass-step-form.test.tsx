/**
 * @file Tests for the buttons under a setup step that can be skipped: what
 * the one that goes on says, which step it sends, and a refusal.
 */
import { render, screen } from '@testing-library/react';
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
  it('skips a step with nothing in it, and sends which step it is', async () => {
    const user = userEvent.setup();
    passStepAction.mockResolvedValue({ ok: true });
    render(<PassStepForm step="branding" isSet={false} />);

    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/setup/email');

    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    const [, formData] = defined(passStepAction.mock.calls[0], 'the call') as [unknown, FormData];
    expect(formData.get('step')).toBe('branding');
  });

  it('continues once something is set', () => {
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
