/**
 * @file Tests for the action of the setup's Basics step: what it saves, and
 * that this browser gets the Admin's own language when that was saved.
 */
import { cookies } from 'next/headers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { saveSetupBasics } from '@/server/setup';

import saveBasicsAction from './actions';

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn(async () => new Headers()) }));
vi.mock('@/lib/i18n/request-locale', () => ({ default: vi.fn(async () => 'en-US') }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/setup', () => ({ saveSetupBasics: vi.fn() }));

/** The Admin. */
const admin = { id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>;

/** Records the cookies that are set. */
const set = vi.fn();

/**
 * The form as the page sends it: the default's own checkbox is off, so only
 * the other languages that are on are sent.
 *
 * @returns The form data.
 */
function basicsForm(): FormData {
  const data = new FormData();
  data.set('name', 'Adiutor Tests');
  data.set('defaultLocale', 'nl-NL');
  data.append('offered', 'en-US');
  data.append('offered', 'es-ES');
  data.set('defaultTimeZone', 'Europe/Amsterdam');
  data.set('defaultTimeFormat', '24h');
  return data;
}

beforeEach(() => {
  set.mockClear();
  vi.mocked(cookies).mockResolvedValue({ set } as unknown as Awaited<ReturnType<typeof cookies>>);
  vi.mocked(getActor).mockResolvedValue(admin);
  vi.mocked(saveSetupBasics).mockReset();
});

describe('saveBasicsAction', () => {
  it('saves every field as an Admin whose basics are missing, and keeps their language here', async () => {
    vi.mocked(saveSetupBasics).mockResolvedValue('en-US');

    expect(await saveBasicsAction(null, basicsForm())).toEqual({ ok: true });

    expect(getActor).toHaveBeenCalledWith({ allowMissingBasics: true });
    expect(saveSetupBasics).toHaveBeenCalledWith({ name: 'app context' }, admin, {
      name: 'Adiutor Tests',
      defaultLocale: 'nl-NL',
      offered: ['en-US', 'es-ES'],
      timeZone: 'Europe/Amsterdam',
      timeFormat: '24h',
      pageLocale: 'en-US',
    });
    expect(set).toHaveBeenCalledExactlyOnceWith('adiutor.locale', 'en-US', expect.anything());
  });

  it('leaves the browser’s language alone when none was saved', async () => {
    vi.mocked(saveSetupBasics).mockResolvedValue(null);

    await saveBasicsAction(null, basicsForm());

    expect(set).not.toHaveBeenCalled();
  });

  it('says why it was refused', async () => {
    vi.mocked(saveSetupBasics).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await saveBasicsAction(null, basicsForm())).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });
    expect(set).not.toHaveBeenCalled();
  });
});
