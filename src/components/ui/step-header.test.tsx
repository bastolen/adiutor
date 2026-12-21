/**
 * @file Tests for a step's heading: it takes focus when the step is shown,
 * unless the address names a card.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import StepHeader from './step-header';

/** Renders the heading of the second of three steps. */
function renderHeader() {
  render(
    <StepHeader
      position="Step 2 of 3 · Required"
      step={2}
      total={3}
      title="Basics"
      intro="What everyone starts with."
      actions={<a href="/dashboard">Finish later</a>}
    />,
  );
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('StepHeader', () => {
  it('shows where the step is, its title and its intro, and focuses the title', () => {
    renderHeader();

    expect(screen.getByText('Step 2 of 3 · Required')).toBeInTheDocument();
    expect(screen.getByText('What everyone starts with.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Finish later' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Basics' })).toHaveFocus();
  });

  it('leaves focus to the card the address names', () => {
    window.history.replaceState(null, '', '/#passkeys');
    renderHeader();

    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
  });
});
