/**
 * @file Tests for a step's buttons: a link or a submit button that goes on,
 * one that skips the step, the way back, and a reason it can't be left yet.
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

  it('offers to skip the step before going on, each sending its own value', () => {
    render(
      <StepActions
        forwardLabel="Go on"
        forwardProps={{ name: 'choice', value: 'done', disabled: true }}
        skip={{ label: 'Skip', name: 'choice', value: 'skipped', loading: true }}
      />,
    );

    const [skip, forward] = screen.getAllByRole('button');
    expect(skip).toHaveAccessibleName('Skip');
    expect(skip).toHaveValue('skipped');
    expect(skip).toHaveAttribute('aria-busy', 'true');
    expect(forward).toHaveAccessibleName('Go on');
    expect(forward).toHaveValue('done');
    expect(forward).toBeDisabled();
    expect(skip?.className).not.toBe(forward?.className);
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
