/**
 * @file Integration tests for the sign-in providers in Settings (decision 0096):
 * what the card shows, saving credentials (tried first, the secret encrypted
 * and kept only for its client ID, with a confirmation, a limit and an audit
 * event), turning a provider off, and that every change counts at once for
 * who can sign in and whose MFA counts, without a restart.
 */
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { queuedJob, setting, user } from '@/db/schema';
import { environmentCredentials, type ProviderCredentials } from '@/lib/sign-in/providers';

import {
  actorFor,
  addPasskey,
  auditEvents,
  connectGitHub,
  createStaffSettings,
  fillRateLimitBucket,
  minutesAgo,
  saveSettings,
  setupTestContext,
  staffActor,
  turnOffGitHubSignIn,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { RATE_LIMITS } from '../rate-limit';
import { openSecret, sealSecret } from '../sealed-secrets';
import { type CheckProviderCredentials, ProviderCheckError } from './provider-credentials-check';
import {
  getSignInProviderSettings,
  saveSignInProvider,
  turnOffSignInProvider,
} from './provider-settings';
import { loadAvailableProviders, loadSignInProviders, openProviderCredentials } from './providers';
import { releaseSignInChangeLock, takeSignInChangeLock } from './sign-in-change-lock';

const { ctx, db } = setupTestContext();

/** The form, as a browser sends it. */
const FORM = {
  provider: 'github',
  clientId: ' adiutor-tests-client ',
  clientSecret: 'adiutor-tests-secret',
};

/** A staff Admin without a second step, so nothing needs a recent confirmation. */
let admin: Actor;

/** The provider's check, which accepts every credential unless a test says otherwise. */
const check = vi.fn<CheckProviderCredentials>();

beforeEach(async () => {
  // Settings decides for every provider.
  turnOffGitHubSignIn();
  environmentCredentials.google = null;
  environmentCredentials.microsoft = null;
  check.mockReset().mockResolvedValue(undefined);
  await createStaffSettings(db);
  admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
});

/**
 * Saves the form as the staff Admin, with the faked check.
 *
 * @param form - What differs from {@link FORM}.
 * @param actor - Who saves it.
 * @returns When it's saved.
 */
const save = (form: Record<string, unknown> = {}, actor: Actor = admin) =>
  saveSignInProvider(ctx, actor, { ...FORM, ...form }, environmentCredentials, check);

/**
 * GitHub's credentials as Settings keeps them.
 *
 * @returns Its stored value, or `null` without a row.
 */
async function stored(): Promise<ProviderCredentials | null> {
  const [row] = await db.select().from(setting).where(eq(setting.key, 'sign_in.github'));
  return (row?.value as ProviderCredentials | undefined) ?? null;
}

describe('saveSignInProvider', () => {
  it('tries the credentials, then saves them with the secret encrypted, and turns it on', async () => {
    expect(await loadSignInProviders(db)).toEqual([]);

    await save();

    expect(check).toHaveBeenCalledExactlyOnceWith(
      'github',
      { clientId: 'adiutor-tests-client', clientSecret: 'adiutor-tests-secret' },
      'https://adiutor.test/api/auth/callback/github',
    );
    const saved = await stored();
    expect(saved?.clientId).toBe('adiutor-tests-client');
    expect(JSON.stringify(saved)).not.toContain('adiutor-tests-secret');
    expect(await openSecret(saved?.clientSecret ?? '')).toBe('adiutor-tests-secret');
    expect(await loadSignInProviders(db)).toEqual(['github']);
    expect(await loadAvailableProviders(db)).toEqual(['github']);
    const [event] = await auditEvents(db, { action: 'sign_in_provider_changed' });
    expect(event).toMatchObject({ actorUserId: admin.id });
    expect(event?.details).toEqual({ staff: true, providerId: 'github' });
  });

  it('keeps the saved secret for the same client ID only', async () => {
    await save();

    await save({ clientSecret: '' });
    expect(check).toHaveBeenLastCalledWith(
      'github',
      { clientId: 'adiutor-tests-client', clientSecret: 'adiutor-tests-secret' },
      expect.any(String),
    );

    check.mockClear();
    await expect(save({ clientId: 'another-client', clientSecret: '' })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.signInProviders.secretNeeded',
    });
    expect(check).not.toHaveBeenCalled();
    expect((await stored())?.clientId).toBe('adiutor-tests-client');
  });

  it('stays off when it was turned off while its kept secret was being tried', async () => {
    await save();
    check.mockImplementation(() => turnOffSignInProvider(ctx, admin, 'github'));

    await expect(save({ clientSecret: '' })).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.signInProviders.changedMeanwhile',
    });

    expect(await stored()).toBeNull();
    expect(await auditEvents(db, { action: 'sign_in_provider_changed' })).toHaveLength(1);
  });

  it('never puts a kept secret back over one saved while it was being tried', async () => {
    await save();
    check.mockImplementationOnce(() => save({ clientSecret: 'newer-secret' }));

    await expect(save({ clientSecret: '' })).rejects.toMatchObject({ code: 'conflict' });

    expect(await openSecret((await stored())?.clientSecret ?? '')).toBe('newer-secret');
  });

  it('saves nothing for someone who stopped being a staff Admin while it was being tried', async () => {
    check.mockImplementation(async () => {
      await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, admin.id));
    });

    await expect(save()).rejects.toMatchObject({ code: 'forbidden' });

    expect(await stored()).toBeNull();
    expect(await auditEvents(db, { action: 'sign_in_provider_changed' })).toHaveLength(0);
  });

  it('asks for the secret again when the saved one can’t be decrypted', async () => {
    await saveSettings(db, {
      'sign_in.github': { clientId: 'adiutor-tests-client', clientSecret: 'not-sealed' },
    });
    expect((await getSignInProviderSettings(ctx, admin))[0]).toMatchObject({
      clientId: 'adiutor-tests-client',
      secretUnreadable: true,
    });

    await expect(save({ clientSecret: '' })).rejects.toMatchObject({
      key: 'errors.signInProviders.secretNeeded',
    });

    await save();
    expect((await getSignInProviderSettings(ctx, admin))[0]?.secretUnreadable).toBe(false);
  });

  it('tells every active staff Admin what happened, and nobody when nothing did', async () => {
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await staffActor(db, 'manager');

    await save();
    await save({ clientSecret: 'newer-secret' });
    await turnOffSignInProvider(ctx, admin, 'github');
    await turnOffSignInProvider(ctx, admin, 'github');

    const told = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'sign-in-provider-changed'))
      .orderBy(asc(queuedJob.id));
    const expected = ['turned_on', 'changed', 'turned_off'].flatMap((change) =>
      [admin.id, sam.id].map((recipientId) => ({
        recipientId,
        byUserId: admin.id,
        provider: 'github',
        change,
      })),
    );
    expect(told.map(({ payload }) => payload)).toEqual(expected);
  });

  it.each(['refused', 'callback', 'unreachable', 'unexpected'] as const)(
    'saves nothing when the check says %s, and logs the kind only',
    async (failure) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      check.mockRejectedValue(new ProviderCheckError(failure));

      await expect(save()).rejects.toMatchObject({
        code: 'invalid',
        key: `errors.signInProviders.check.${failure}`,
      });

      expect(await stored()).toBeNull();
      expect(await auditEvents(db, { action: 'sign_in_provider_changed' })).toEqual([]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('adiutor-tests');
      warn.mockRestore();
    },
  );

  it('needs a second step from the last 15 minutes', async () => {
    await addPasskey(db, admin.id);
    const stale = await actorFor(db, admin.id, {
      confirmedAt: minutesAgo(16),
      method: 'passkey',
    });
    await expect(save({}, stale)).rejects.toMatchObject({ code: 'confirmation_required' });
    expect(check).not.toHaveBeenCalled();

    const fresh = await actorFor(db, admin.id, { confirmedAt: minutesAgo(1), method: 'passkey' });
    await save({}, fresh);
    expect(await stored()).not.toBeNull();
  });

  it('is refused while the environment chooses the credentials', async () => {
    environmentCredentials.github = { clientId: 'from-env', clientSecret: 'from-env' };

    await expect(save()).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.signInProviders.fromEnvironment',
    });
    await expect(turnOffSignInProvider(ctx, admin, 'github')).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('is limited per staff Admin', async () => {
    await fillRateLimitBucket(
      db,
      `sign-in-provider-check:user:${admin.id}`,
      RATE_LIMITS.providerChecksPerUser.limit,
    );

    await expect(save()).rejects.toMatchObject({ code: 'rate_limited' });
    expect(check).not.toHaveBeenCalled();
  });

  it.each([
    { provider: 'gitlab' },
    { clientId: '  ' },
    { clientId: 'with a space' },
    { clientId: 'x'.repeat(256) },
    { clientSecret: 'line\nbreak' },
    { clientSecret: 'x'.repeat(256) },
  ])('refuses %j', async (form) => {
    await expect(save(form)).rejects.toBeInstanceOf(ZodError);
    expect(check).not.toHaveBeenCalled();
  });
});

describe('getSignInProviderSettings', () => {
  it('shows who chooses each provider, its client ID and callback address, never a secret', async () => {
    environmentCredentials.google = { clientId: 'from-env', clientSecret: 'env-secret' };
    await save();

    const shown = await getSignInProviderSettings(ctx, admin);

    expect(shown).toEqual([
      {
        provider: 'github',
        source: 'settings',
        clientId: 'adiutor-tests-client',
        directory: null,
        callbackUrl: 'https://adiutor.test/api/auth/callback/github',
        secretUnreadable: false,
        losingMfa: 0,
        keepsOwnMfa: false,
      },
      {
        provider: 'google',
        source: 'environment',
        clientId: 'from-env',
        directory: null,
        callbackUrl: 'https://adiutor.test/api/auth/callback/google',
        secretUnreadable: false,
        losingMfa: 0,
        keepsOwnMfa: false,
      },
      {
        provider: 'microsoft',
        source: 'settings',
        clientId: null,
        directory: null,
        callbackUrl: 'https://adiutor.test/api/auth/callback/microsoft',
        secretUnreadable: false,
        losingMfa: 0,
        keepsOwnMfa: false,
      },
    ]);
  });

  it('counts who would lose the MFA their role requires, and says whether the reader would', async () => {
    await save();
    const manager = await staffActor(db, 'manager');
    await connectGitHub(db, manager.id);
    // Doesn't need MFA, so they don't count.
    await connectGitHub(db, (await staffActor(db, 'support')).id);
    // Keeps a passkey.
    const both = await staffActor(db, 'manager');
    await connectGitHub(db, both.id);
    await addPasskey(db, both.id);

    expect((await getSignInProviderSettings(ctx, await actorFor(db, admin.id)))[0]).toMatchObject({
      losingMfa: 1,
      keepsOwnMfa: false,
    });

    await connectGitHub(db, admin.id);
    expect((await getSignInProviderSettings(ctx, await actorFor(db, admin.id)))[0]).toMatchObject({
      losingMfa: 2,
      keepsOwnMfa: true,
    });
  });
});

describe('turnOffSignInProvider', () => {
  it('forgets the credentials, ends the MFA it gave at once, and is recorded once', async () => {
    await save();
    const manager = await staffActor(db, 'manager');
    await connectGitHub(db, manager.id);
    expect((await actorFor(db, manager.id)).mfaEnabled).toBe(true);

    await turnOffSignInProvider(ctx, admin, 'github');
    await turnOffSignInProvider(ctx, admin, 'github');

    expect(await stored()).toBeNull();
    expect(await loadSignInProviders(db)).toEqual([]);
    expect((await actorFor(db, manager.id)).mfaEnabled).toBe(false);
    const events = await auditEvents(db, { action: 'sign_in_provider_turned_off' });
    expect(events.map(({ details }) => details)).toEqual([{ staff: true, providerId: 'github' }]);

    // Turned on again, the account that stayed connected counts again.
    await save();
    expect((await actorFor(db, manager.id)).mfaEnabled).toBe(true);
  });

  it('is refused to a staff Admin whose only MFA it is, until they have another', async () => {
    await save();
    await connectGitHub(db, admin.id);
    const own = await actorFor(db, admin.id, { confirmedAt: minutesAgo(1), method: 'github' });

    await expect(turnOffSignInProvider(ctx, own, 'github')).rejects.toMatchObject({
      code: 'forbidden',
      key: 'errors.signInProviders.keepsYourMfa',
    });
    expect(await stored()).not.toBeNull();

    await addPasskey(db, admin.id);
    const withPasskey = await actorFor(db, admin.id, {
      confirmedAt: minutesAgo(1),
      method: 'passkey',
    });
    await turnOffSignInProvider(ctx, withPasskey, 'github');
    expect(await stored()).toBeNull();
  });

  it('judges the MFA as it is now, not as it was loaded with the actor', async () => {
    await save();
    await connectGitHub(db, admin.id);
    const confirmed = await actorFor(db, admin.id, {
      confirmedAt: minutesAgo(1),
      method: 'github',
    });
    // As if their passkey was removed in another tab after this request loaded them.
    const loadedBefore = { ...confirmed, mfaState: { ...confirmed.mfaState, passkeyCount: 1 } };

    await expect(turnOffSignInProvider(ctx, loadedBefore, 'github')).rejects.toMatchObject({
      key: 'errors.signInProviders.keepsYourMfa',
    });
  });

  it('waits its turn behind another change to how the staff Admin signs in', async () => {
    await save();
    const lock = await takeSignInChangeLock(ctx, admin.id);
    if (!lock) {
      throw new Error('Expected the lock to be free.');
    }
    await expect(turnOffSignInProvider(ctx, admin, 'github')).rejects.toMatchObject({
      code: 'conflict',
    });
    await releaseSignInChangeLock(ctx, lock);
    await turnOffSignInProvider(ctx, admin, 'github');
    expect(await stored()).toBeNull();
  });

  it('needs a second step from the last 15 minutes', async () => {
    await save();
    await addPasskey(db, admin.id);

    await expect(
      turnOffSignInProvider(ctx, await actorFor(db, admin.id), 'github'),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
  });
});

describe('openProviderCredentials', () => {
  it('takes the environment’s over the saved ones', async () => {
    await save();
    environmentCredentials.github = { clientId: 'from-env', clientSecret: 'env-secret' };

    expect(await openProviderCredentials(db)).toEqual({
      github: { clientId: 'from-env', clientSecret: 'env-secret' },
      google: null,
      microsoft: null,
    });
  });

  it('leaves out a provider whose secret can’t be decrypted, and says so without any value', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await saveSettings(db, {
      'sign_in.github': { clientId: 'adiutor-tests-client', clientSecret: 'not-sealed' },
      'sign_in.google': {
        clientId: 'google-client',
        clientSecret: await sealSecret('google-secret'),
      },
    });

    expect(await openProviderCredentials(db)).toEqual({
      github: null,
      google: { clientId: 'google-client', clientSecret: 'google-secret' },
      microsoft: null,
    });
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'The client secret of github sign-in could not be decrypted.',
    );
    error.mockRestore();
  });
});

describe('a provider whose accounts live in directories', () => {
  /** The directory the app belongs to. */
  const DIRECTORY = '00000000-aaaa-4bbb-8ccc-000000000001';

  /** The form for Microsoft. */
  const MICROSOFT = { provider: 'microsoft', directoryId: ` ${DIRECTORY.toUpperCase()} ` };

  it.each([
    ['any', false],
    ['directory', true],
  ])('is tried with and keeps its directory, for %s account', async (accounts, only) => {
    await save({ ...MICROSOFT, accounts });

    const directory = { id: DIRECTORY, only };
    expect(check).toHaveBeenCalledExactlyOnceWith(
      'microsoft',
      { clientId: 'adiutor-tests-client', clientSecret: 'adiutor-tests-secret', directory },
      expect.stringContaining('/api/auth/callback/microsoft'),
    );
    const shown = await getSignInProviderSettings(ctx, admin);
    expect(shown.map(({ provider, directory: of }) => [provider, of])).toEqual([
      ['github', null],
      ['google', null],
      ['microsoft', directory],
    ]);
  });

  it.each([
    [{ directoryId: '' }],
    [{ directoryId: 'common' }],
    [{ directoryId: `${DIRECTORY}/../common` }],
    [{ accounts: '' }],
    [{ accounts: 'everyone' }],
  ])('is refused with %j', async (wrong) => {
    await expect(save({ ...MICROSOFT, accounts: 'any', ...wrong })).rejects.toThrow(ZodError);
    expect(check).not.toHaveBeenCalled();
  });

  it('is recorded as opened when it stops being for one directory only', async () => {
    await save({ ...MICROSOFT, accounts: 'directory' });
    await save({ ...MICROSOFT, accounts: 'any' });
    await save({ ...MICROSOFT, accounts: 'any' });
    await save({ ...MICROSOFT, accounts: 'directory' });

    const events = await auditEvents(db, { action: 'sign_in_provider_changed' });
    const plain = { staff: true, providerId: 'microsoft' };
    expect(events.map(({ details }) => details)).toHaveLength(4);
    expect(events.filter(({ details }) => 'openedToAnyDirectory' in (details as object))).toEqual([
      expect.objectContaining({ details: { ...plain, openedToAnyDirectory: true } }),
    ]);
  });

  it('is the only one that keeps a directory', async () => {
    await save({ directoryId: DIRECTORY, accounts: 'directory' });

    expect(check.mock.calls[0]?.[1]).toEqual({
      clientId: 'adiutor-tests-client',
      clientSecret: 'adiutor-tests-secret',
    });
  });
});
