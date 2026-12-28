/**
 * @file Tests for the settings' definitions: the fallback of every setting,
 * the values each refuses, how a moment is stored and read, and the check
 * that keeps the default language offered.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { LOCALES } from '@/lib/i18n/locales';

import {
  SETTING_CHECKS,
  SETTING_KEYS,
  type SettingValues,
  settingValue,
  storedSettingValue,
} from './registry';

/** Every setting's fallback, the values readers get before anything is saved. */
const FALLBACKS: SettingValues = {
  'staff.name': 'Adiutor',
  'staff.default_locale': null,
  'staff.offered_locales': LOCALES,
  'staff.default_time_zone': 'UTC',
  'staff.default_time_format': '24h',
  'requests.prefix': 'AD',
  'requests.email_type': null,
  'slas.business_hours': { opensAt: 540, closesAt: 1020, workingDays: [1, 2, 3, 4, 5] },
  'hours.enabled': false,
  'projects.enabled': false,
  'ratings.enabled': false,
  'api.enabled': false,
  'hours.rounding': 1,
  'hours.low_minutes': 120,
  'hours.email_low': true,
  'hours.email_used_up': true,
  'hours.email_expiring': true,
  'hours.email_added': true,
  'brand.accent': null,
  'brand.accent_dark': null,
  'brand.tint': null,
  'brand.forced_theme': null,
  'requests.last_number': 0,
  'jobs.last_tick': null,
  'setup.completed_at': null,
  'setup.guide': null,
  'attachments.storage': null,
  'attachments.max_file_mb': 10,
  'attachments.enabled': false,
  'email.smtp': null,
  'email.imap': null,
  'sign_in.github': null,
  'sign_in.google': null,
  'sign_in.microsoft': null,
};

describe('the settings', () => {
  it('each read as their fallback without a row', () => {
    expect(
      Object.fromEntries(SETTING_KEYS.map((key) => [key, storedSettingValue(key, undefined)])),
    ).toEqual(FALLBACKS);
  });

  it.each([
    ['staff.name', ''],
    ['staff.default_locale', 'fr-FR'],
    ['staff.offered_locales', []],
    ['staff.offered_locales', ['en-US', 'fr-FR']],
    ['staff.default_time_zone', 'Mars/Olympus_Mons'],
    ['staff.default_time_format', 'h23'],
    ['requests.prefix', '1AD'],
    ['slas.business_hours', { opensAt: 1020, closesAt: 540, workingDays: [1] }],
    ['slas.business_hours', { opensAt: 540, closesAt: 1020, workingDays: [] }],
    ['slas.business_hours', { opensAt: 540, closesAt: 1440, workingDays: [1] }],
    ['slas.business_hours', { opensAt: 540, closesAt: 1020, workingDays: [0] }],
    ['hours.enabled', 'yes'],
    ['ratings.enabled', 'yes'],
    ['api.enabled', 'yes'],
    ['hours.rounding', 0],
    ['hours.rounding', 20],
    ['hours.rounding', '15'],
    ['hours.email_low', 'no'],
    ['brand.accent', 'teal'],
    ['brand.accent_dark', '#12345'],
    ['brand.tint', '#0e5655;}body{color:red'],
    ['brand.forced_theme', 'dark" onload="x'],
    ['brand.forced_theme', 'system'],
    ['requests.last_number', -1],
    ['requests.last_number', 1.5],
    ['jobs.last_tick', 'yesterday'],
    ['setup.completed_at', null],
    ['setup.guide', { steps: { basics: 'later' }, finishedAt: null }],
    ['setup.guide', { steps: { basics: 'skipped' }, finishedAt: null }],
    ['setup.guide', { steps: { email: 'left' }, finishedAt: null }],
    ['setup.guide', { steps: { somethingElse: 'done' }, finishedAt: null }],
    ['attachments.storage', { driver: 'local', dir: '' }],
    ['attachments.storage', { driver: 'ftp', dir: '/data' }],
    ['attachments.max_file_mb', 0],
    ['attachments.max_file_mb', 51],
  ] as const)('refuse to write %s as %j', (key, value) => {
    expect(() => settingValue(key, value)).toThrow(ZodError);
  });

  it.each([
    ['staff.default_locale', 'fr-FR'],
    ['staff.offered_locales', 'en-US'],
    ['brand.accent', 'red'],
    ['brand.tint', '#0E5655;}'],
    ['brand.forced_theme', 'system'],
    ['brand.forced_theme', 'DARK'],
    ['requests.last_number', '142'],
    ['slas.business_hours', { opensAt: '09:00', closesAt: '17:00', workingDays: [1] }],
    ['jobs.last_tick', 1_795_000_000_000],
    ['setup.guide', { steps: 'done' }],
    ['attachments.storage', { driver: 's3', endpoint: 'not an address' }],
    ['attachments.max_file_mb', 'ten'],
  ] as const)('read %s stored as %j as their fallback', (key, stored) => {
    expect(storedSettingValue(key, stored)).toEqual(FALLBACKS[key]);
  });

  it('write a value as their schema gives it, e.g. a prefix in capitals', () => {
    expect(settingValue('requests.prefix', ' help ')).toBe('HELP');
    expect(settingValue('brand.accent', ' C2185B ')).toBe('#c2185b');
    expect(settingValue('brand.tint', '#2E7D32')).toBe('#2e7d32');
    expect(settingValue('brand.accent_dark', null)).toBeNull();
    expect(settingValue('staff.offered_locales', ['nl-NL'])).toEqual(['nl-NL']);
    expect(
      settingValue('slas.business_hours', { opensAt: 480, closesAt: 960, workingDays: [5, 1, 5] }),
    ).toEqual({ opensAt: 480, closesAt: 960, workingDays: [1, 5] });
  });

  it('store a moment as its ISO string, and read it back as the same moment', () => {
    const moment = new Date('2026-11-21T18:00:00.123Z');
    const stored: unknown = JSON.parse(JSON.stringify(settingValue('jobs.last_tick', moment)));

    expect(stored).toBe('2026-11-21T18:00:00.123Z');
    expect(storedSettingValue('jobs.last_tick', stored)).toEqual(moment);
    expect(storedSettingValue('setup.completed_at', stored)).toEqual(moment);
  });
});

describe('the checks between settings', () => {
  /**
   * Whether every check holds for the settings with some values changed.
   *
   * @param change - The values that differ from the fallbacks.
   * @returns Whether they all hold.
   */
  const holds = (change: Partial<SettingValues>) =>
    SETTING_CHECKS.every((check) => check.holds({ ...FALLBACKS, ...change }));

  it('keep the default language among the languages offered', () => {
    expect(holds({})).toBe(true);
    expect(holds({ 'staff.default_locale': 'nl-NL' })).toBe(true);
    expect(
      holds({ 'staff.default_locale': 'nl-NL', 'staff.offered_locales': ['en-US', 'es-ES'] }),
    ).toBe(false);
    // Before setup there's no default, so any languages may be offered.
    expect(holds({ 'staff.offered_locales': ['es-ES'] })).toBe(true);
  });
});
