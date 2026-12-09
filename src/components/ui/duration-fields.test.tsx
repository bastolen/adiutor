/**
 * @file Tests for the hours and minutes fields of one length of time.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import DurationFields from './duration-fields';

describe('DurationFields', () => {
  it('shows a time in hours and minutes, in a group named after it', () => {
    render(
      <DurationFields
        legend="Time"
        hoursName="hours"
        minutesName="minutes"
        maxHours={24}
        minutes={95}
      />,
    );

    const group = within(screen.getByRole('group', { name: 'Time' }));
    const hours = group.getByRole('spinbutton', { name: 'Hours' });
    expect(hours).toHaveValue(1);
    expect(hours).toHaveAttribute('name', 'hours');
    expect(hours).toHaveAttribute('max', '24');
    const minutes = group.getByRole('spinbutton', { name: 'Minutes' });
    expect(minutes).toHaveValue(35);
    expect(minutes).toHaveAttribute('name', 'minutes');
    expect(minutes).toHaveAttribute('max', '59');
  });

  it('starts empty without a time', () => {
    render(<DurationFields legend="Time" hoursName="hours" minutesName="minutes" maxHours={24} />);

    expect(screen.getByRole('spinbutton', { name: 'Hours' })).toHaveValue(null);
    expect(screen.getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(null);
    expect(screen.getByRole('group', { name: 'Time' })).not.toHaveAttribute('aria-describedby');
  });

  it('describes the group with its hint', () => {
    render(
      <DurationFields
        legend="Low below"
        hoursName="hours"
        minutesName="minutes"
        maxHours={999}
        description="Below this, the balance says Low."
      />,
    );

    expect(screen.getByRole('group', { name: 'Low below' })).toHaveAccessibleDescription(
      'Below this, the balance says Low.',
    );
  });
});
