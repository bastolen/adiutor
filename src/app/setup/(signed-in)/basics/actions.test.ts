/**
 * @file Tests for the action of the setup's Basics step: what it saves, and
 * that this browser gets the Admin's own language when that was saved.
 */
import { cookies } from 'next/headers';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SetupGuide } from '@/lib/setup';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { readSetupGuide, saveSetupBasics } from '@/server/setup';

import saveBasicsAction from './actions';

vi.mock('next/headers', () => ({ cookies: vi.fn(), headers: vi.fn(async () => new Headers()) }));
vi.mock('@/lib/i18n/request-locale', () => ({ default: vi.fn(async () => 'en-US') }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context', db: 'the database' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/setup', () => ({
  saveSetupBasics: vi.fn(),
  readSetupGuide: vi.fn(),
  /**
   * An Admin with their second step.
   *
   * @param _actor - The Admin (unused).
   * @param guide - The stored progress.
   * @returns How far the setup is.
   */
  setupProgressOf: (_actor: unknown, guide: SetupGuide | null) => ({
    accountMade: true,
    secured: true,
    guide,
  }),
}));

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
  vi.mocked(readSetupGuide).mockResolvedValue({ steps: { basics: 'done' }, finishedAt: null });
});

describe('saveBasicsAction', () => {
  it('saves every field as an Admin whose basics are missing, and keeps their language here', async () => {
    vi.mocked(saveSetupBasics).mockResolvedValue('en-US');

    expect(await saveBasicsAction(null, basicsForm())).toEqual({
      ok: true,
      data: '/setup/email',
    });

    expect(getActor).toHaveBeenCalledWith({ allowMissingBasics: true });
    expect(saveSetupBasics).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'app context' }),
      admin,
      {
        name: 'Adiutor Tests',
        defaultLocale: 'nl-NL',
        offered: ['en-US', 'es-ES'],
        timeZone: 'Europe/Amsterdam',
        timeFormat: '24h',
        pageLocale: 'en-US',
      },
    );
    expect(set).toHaveBeenCalledExactlyOnceWith('adiutor.locale', 'en-US', expect.anything());
  });

  it('leaves the browser’s language alone when none was saved', async () => {
    vi.mocked(saveSetupBasics).mockResolvedValue(null);

    await saveBasicsAction(null, basicsForm());

    expect(set).not.toHaveBeenCalled();
  });

  it('goes on with the first step that is left, or the dashboard when there is none', async () => {
    vi.mocked(saveSetupBasics).mockResolvedValue(null);

    vi.mocked(readSetupGuide).mockResolvedValue({
      steps: { basics: 'done', email: 'done', branding: 'skipped' },
      finishedAt: null,
    });
    expect(await saveBasicsAction(null, basicsForm())).toEqual({
      ok: true,
      data: '/setup/requests',
    });

    // An installation without a guided setup: its Admin came from Settings.
    vi.mocked(readSetupGuide).mockResolvedValue(null);
    expect(await saveBasicsAction(null, basicsForm())).toEqual({ ok: true, data: '/dashboard' });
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
