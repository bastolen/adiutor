/**
 * @file Tests for the form that turns ratings of done requests on or off,
 * on the Requests tab of Settings (decision 0079).
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { setRatingsEnabledAction } from './actions';
import RatingsSettingsForm from './ratings-settings-form';

vi.mock('./actions', () => ({ setRatingsEnabledAction: vi.fn() }));

afterEach(() => {
  vi.mocked(setRatingsEnabledAction).mockReset();
});

describe('RatingsSettingsForm', () => {
  it('shows whether ratings are on, and sends the box ticked', async () => {
    vi.mocked(setRatingsEnabledAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<RatingsSettingsForm enabled={false} />);

    const box = screen.getByRole('checkbox', { name: 'Ask companies to rate done requests' });
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Save ratings setting' }));

    const [, data] = defined(vi.mocked(setRatingsEnabledAction).mock.calls.at(-1), 'the last call');
    expect(data.get('enabled')).toBe('yes');
    // The form edits a saved setting, so it keeps what was saved.
    expect(box).toBeChecked();
  });

  it('sends no box when it’s turned off', async () => {
    vi.mocked(setRatingsEnabledAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<RatingsSettingsForm enabled />);

    await user.click(screen.getByRole('checkbox', { name: 'Ask companies to rate done requests' }));
    await user.click(screen.getByRole('button', { name: 'Save ratings setting' }));

    const [, data] = defined(vi.mocked(setRatingsEnabledAction).mock.calls.at(-1), 'the last call');
    expect(data.get('enabled')).toBeNull();
  });
});
