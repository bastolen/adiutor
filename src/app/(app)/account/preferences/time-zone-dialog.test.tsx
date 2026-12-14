/**
 * @file Tests for the account's time zone dialog. How the page loads afresh is
 * `loadFresh`'s own concern (`load-fresh.test.ts`), so it's mocked here, and
 * so is the browser's zone.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';
import { timeZoneOptions } from '@/lib/i18n/time-zones';

import renderInLocale from '../../../../../tests/i18n/render';
import { TIME_ZONE_SAVED_PATH } from '../account-sections';
import { saveTimeZoneAction } from '../actions';
import TimeZoneDialog from './time-zone-dialog';

/** The full page load and the browser's zone, mocked. */
const { loadFresh, useBrowserTimeZone } = vi.hoisted(() => ({
  loadFresh: vi.fn(),
  useBrowserTimeZone: vi.fn<() => string | null>(() => null),
}));

vi.mock('../actions', () => ({ saveTimeZoneAction: vi.fn() }));
vi.mock('@/components/ui/load-fresh', () => ({ default: loadFresh }));
vi.mock('@/lib/i18n/use-browser-time-zone', () => ({ default: useBrowserTimeZone }));

/** The zones to pick from, as the page makes them. */
const OPTIONS = timeZoneOptions(new Date('2026-12-01T12:00:00Z'), 'Europe/Amsterdam');

afterEach(() => {
  loadFresh.mockClear();
  useBrowserTimeZone.mockReset().mockReturnValue(null);
  vi.mocked(saveTimeZoneAction).mockReset();
});

describe('TimeZoneDialog', () => {
  it('starts on the account’s zone, each zone with its offset', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="Europe/Amsterdam" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));

    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveTextContent(
      'Amsterdam (UTC+01:00)',
    );
  });

  it('lists the zones under their regions, in the reader’s language, and finds a city', async () => {
    const user = userEvent.setup();
    renderInLocale('nl-NL', <TimeZoneDialog timeZone="Europe/Amsterdam" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Tijdzone bewerken' }));
    await user.click(screen.getByRole('combobox', { name: 'Tijdzone' }));
    expect(screen.getByRole('group', { name: 'Europa' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Stille Oceaan' })).toBeInTheDocument();
    await user.keyboard('tokyo');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Tokyo (UTC+09:00)',
    ]);
    expect(screen.getByRole('group', { name: 'Azië' })).toBeInTheDocument();
  });

  it('saves the chosen zone and loads the page afresh, staying open and busy', async () => {
    vi.mocked(saveTimeZoneAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="Europe/Amsterdam" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));
    await user.click(screen.getByRole('combobox', { name: 'Time zone' }));
    await user.keyboard('new york{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save time zone' }));

    await waitFor(() =>
      expect(loadFresh).toHaveBeenCalledExactlyOnceWith(TIME_ZONE_SAVED_PATH, { everyTab: false }),
    );
    expect(vi.mocked(saveTimeZoneAction).mock.calls[0]?.[1].get('timeZone')).toBe(
      'America/New_York',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('offers the browser’s zone, and keeps the button where focus is once it’s chosen', async () => {
    useBrowserTimeZone.mockReturnValue('Asia/Tokyo');
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="Europe/Amsterdam" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));
    expect(screen.getByText('This browser is set to Asia/Tokyo.')).toBeInTheDocument();
    const useBrowser = screen.getByRole('button', { name: 'Use this browser’s zone' });
    await user.click(useBrowser);

    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveTextContent('Tokyo');
    expect(useBrowser).toHaveFocus();
    expect(useBrowser).toHaveAttribute('aria-disabled', 'true');
  });

  it('adds the browser’s zone when the list names it otherwise', async () => {
    const options = OPTIONS.filter(({ value }) => value !== 'Asia/Kolkata');
    useBrowserTimeZone.mockReturnValue('Asia/Kolkata');
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="Europe/Amsterdam" options={options} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));
    await user.click(screen.getByRole('button', { name: 'Use this browser’s zone' }));

    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveTextContent(
      'Kolkata (UTC+05:30)',
    );
  });

  it('shows why saving failed, stays open and loads nothing', async () => {
    vi.mocked(saveTimeZoneAction).mockResolvedValue({
      ok: false,
      message: 'Choose one of the time zones.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="UTC" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));
    await user.click(screen.getByRole('button', { name: 'Save time zone' }));

    expect(await screen.findByText('Choose one of the time zones.')).toBeInTheDocument();
    expect(loadFresh).not.toHaveBeenCalled();
  });

  it('starts on the saved zone again after the dialog was cancelled', async () => {
    useBrowserTimeZone.mockReturnValue('Asia/Tokyo');
    const user = userEvent.setup();
    renderInLocale('en-US', <TimeZoneDialog timeZone="Europe/Amsterdam" options={OPTIONS} />);

    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));
    await user.click(screen.getByRole('button', { name: 'Use this browser’s zone' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Time zone' }));

    expect(screen.getByRole('combobox', { name: 'Time zone' })).toHaveTextContent('Amsterdam');
    expect(screen.getByRole('button', { name: 'Use this browser’s zone' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('turns the button off while a staff member is signed in as the user', () => {
    renderInLocale(
      'nl-NL',
      <>
        <TimeZoneDialog timeZone="UTC" options={OPTIONS} />
        <SignedInAsMarker />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Tijdzone bewerken' })).toHaveAttribute('disabled');
  });
});
