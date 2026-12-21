/**
 * @file Tests for the rows settings are shown in.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import SettingRow, { SettingList } from './setting-row';

describe('SettingRow', () => {
  it('shows each setting’s name, value, note and buttons in an item of the list', () => {
    render(
      <SettingList>
        <SettingRow name="Default time zone" value="UTC" note="For everyone without their own">
          <button type="button">Edit</button>
        </SettingRow>
        <SettingRow name="Largest file" value="25 MB" />
      </SettingList>,
    );

    const [zone, largest] = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(zone).toHaveTextContent('Default time zoneUTCFor everyone without their ownEdit');
    expect(largest?.textContent).toBe('Largest file25 MB');
  });

  it('shows an icon before the name', () => {
    render(<SettingRow name="GitHub" icon={<svg data-testid="icon" />} value="On" />);

    const name = screen.getByText('GitHub');
    expect(screen.getByTestId('icon').nextElementSibling).toBe(name);
  });
});
