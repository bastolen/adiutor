/**
 * @file Tests for a step's buttons: a link or a submit button that goes on,
 * the way back, and a reason it can't be left yet.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import StepActions from './step-actions';

describe('StepActions', () => {
  it('submits the form it’s in without a next page', () => {
    render(<StepActions forwardLabel="Save" loading />);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('links to the next and the previous step', () => {
    render(
      <StepActions
        back={{ href: '/one', label: 'Back' }}
        forwardLabel="Continue"
        forwardHref="/three"
      />,
    );

    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/one');
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/three');
  });

  it('looks secondary when going on leaves the step as it was', () => {
    const { rerender } = render(<StepActions forwardLabel="Go on" />);
    const primary = screen.getByRole('button', { name: 'Go on' }).className;

    rerender(<StepActions forwardLabel="Go on" forwardVariant="secondary" />);

    expect(screen.getByRole('button', { name: 'Go on' }).className).not.toBe(primary);
  });

  it('keeps the button focusable while it’s blocked, with the reason', () => {
    render(
      <StepActions forwardLabel="Continue" forwardHref="/three" blockedReason="Add one first." />,
    );

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(button).toHaveAccessibleDescription('Add one first.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
