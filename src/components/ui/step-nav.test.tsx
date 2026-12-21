/**
 * @file Tests for the list of steps: links, the current step, a step that
 * can't be opened, and states in words.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import StepNav, { type StepNavGroup } from './step-nav';

/** Two groups: a done step and the current one, then one that can't be opened and a skipped one. */
const GROUPS: StepNavGroup[] = [
  {
    key: 'first',
    label: 'Required',
    steps: [
      {
        key: 'one',
        number: 1,
        label: 'One',
        href: '/one',
        status: 'done',
        current: false,
        state: 'Done',
      },
      {
        key: 'two',
        number: 2,
        label: 'Two',
        href: '/two',
        status: 'left',
        current: true,
        state: '',
      },
    ],
  },
  {
    key: 'second',
    label: 'Optional',
    steps: [
      {
        key: 'three',
        number: 3,
        label: 'Three',
        href: null,
        status: 'left',
        current: false,
        state: 'Not available yet',
      },
      {
        key: 'four',
        number: 4,
        label: 'Four',
        href: '/four',
        status: 'skipped',
        current: false,
        state: 'Skipped',
      },
    ],
  },
];

describe('StepNav', () => {
  it('links to the steps that can be opened, with their state in the name', () => {
    render(<StepNav label="Steps" groups={GROUPS} />);

    expect(screen.getByRole('navigation', { name: 'Steps' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'One Done' })).toHaveAttribute('href', '/one');
    expect(screen.getByRole('link', { name: 'Two' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getAllByRole('link')).toHaveLength(3);
    // A picture of how it stands instead of its number.
    expect(screen.getByRole('link', { name: 'Four Skipped' })).not.toHaveTextContent('4');
    expect(screen.getByText('Three').parentElement).toHaveTextContent('Three Not available yet');
  });

  it('says when a step was chosen', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(<StepNav label="Steps" groups={GROUPS} onNavigate={onNavigate} />);

    await user.click(screen.getByRole('link', { name: 'One Done' }));

    expect(onNavigate).toHaveBeenCalledOnce();
  });
});
