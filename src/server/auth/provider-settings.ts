/**
 * @file Signing in with GitHub, Google and Microsoft, as staff Admins set it up on the
 * General tab of Settings (decision 0096), unless the server's environment
 * does. A provider's credentials are tried with the provider before they're
 * saved, the client secret is encrypted (`sealSecret`) and never shown
 * again, and a saved one only stays with its client ID. Every change is
 * recorded and told to every staff Admin. Turning a provider off takes its MFA away from everyone (provider MFA only counts while its
 * sign-in is on), so the card says for how many people that matters, and a
 * staff Admin can't take away their own.
 */
import { needsProviderForMfa, needsRecentConfirmation } from '@/lib/authz/mfa';
import { OAUTH_PROVIDERS, type OAuthProvider } from '@/lib/sign-in/oauth-providers';
import {
  type CredentialsByProvider,
  environmentCredentials,
  type ProviderCredentials,
  type ProviderDirectory,
} from '@/lib/sign-in/providers';
import { signInProviderFormSchema, signInProviderSchema } from '@/lib/validation';

import {
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
  getGlobalPermissions,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import checkBeforeSaving from '../check-before-save';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { openSecret, sealSecret, secretToSave } from '../sealed-secrets';
import { readSettings, writeSettings } from '../settings';
import { loadMfaContext, loadMfaRoles, loadMfaStates, loadUsersWithProviderMfa } from './mfa-state';
import {
  checkedName,
  checkProviderCredentials,
  type CheckProviderCredentials,
  providerCheckFailureOf,
} from './provider-credentials-check';
import { tellStaffAdminsOfProviderChange } from './provider-notice';
import { PROVIDER_SETTINGS } from './providers';
import { withSignInChangeLock } from './sign-in-change-lock';

/** What the card shows of one provider. Never its secret. */
export interface SignInProviderSettings {
  /** The provider. */
  provider: OAuthProvider;
  /** Who chooses its credentials: the server's environment, which the card only shows, or Settings. */
  source: 'environment' | 'settings';
  /** The client ID people sign in through, or `null` while its sign-in is off. */
  clientId: string | null;
  /**
   * The directory its app belongs to, for a provider that has them; `null`
   * when there's none to show.
   */
  directory: ProviderDirectory | null;
  /** The address to register at the provider, where it sends people back to. */
  callbackUrl: string;
  /** Whether the saved client secret can't be decrypted, so nobody can sign in until it's given again. */
  secretUnreadable: boolean;
  /** How many active people whose role requires MFA would be left without it when it's turned off. */
  losingMfa: number;
  /** Whether the reader is one of them: they can't turn it off before setting up another step. */
  keepsOwnMfa: boolean;
}

/**
 * The address a provider sends people back to after signing in there.
 *
 * @param ctx - Service context (only the app's address is used).
 * @param provider - The provider.
 * @returns The address.
 */
function callbackUrlOf(ctx: Pick<ServiceContext, 'baseUrl'>, provider: OAuthProvider): string {
  return `${ctx.baseUrl}/api/auth/callback/${provider}`;
}

/**
 * Decrypts a saved client secret.
 *
 * @param saved - The credentials as Settings keeps them.
 * @returns The secret, or `undefined` when it can't be decrypted (the auth secret it was saved with
 *   is gone), so it has to be given again.
 */
async function openSaved(saved: ProviderCredentials): Promise<string | undefined> {
  try {
    return await openSecret(saved.clientSecret);
  } catch {
    return undefined;
  }
}

/**
 * Counts the active people whose role requires MFA and who'd be left
 * without it when a provider's sign-in is turned off.
 *
 * @param ctx - Service context (only the database is used).
 * @param actor - The reader, whose providers are used.
 * @param provider - The provider.
 * @returns How many there are.
 */
async function countLosingMfa(
  ctx: Pick<ServiceContext, 'db'>,
  actor: Actor,
  provider: OAuthProvider,
): Promise<number> {
  // Only an MFA provider's accounts are ever marked as protected with MFA.
  const userIds = await loadUsersWithProviderMfa(ctx.db, [provider]);
  const [states, roles] = await Promise.all([
    loadMfaStates(ctx.db, userIds),
    loadMfaRoles(ctx.db, userIds),
  ]);
  return userIds.filter((id) => {
    const state = states.get(id);
    return (
      state !== undefined &&
      needsProviderForMfa(state, roles.get(id) ?? null, provider, actor.availableProviders)
    );
  }).length;
}

/**
 * Reads the sign-in providers' card.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The credentials the server's environment gives.
 * @returns Each provider, in the order of `OAUTH_PROVIDERS`.
 */
export async function getSignInProviderSettings(
  ctx: ServiceContext,
  actor: Actor,
  environment: CredentialsByProvider = environmentCredentials,
): Promise<SignInProviderSettings[]> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const saved = await readSettings(ctx.db, Object.values(PROVIDER_SETTINGS));
  return Promise.all(
    OAUTH_PROVIDERS.map(async (provider) => {
      const chosen = environment[provider];
      const kept: ProviderCredentials | null = chosen ? null : saved[PROVIDER_SETTINGS[provider]];
      const clientId = (chosen ?? kept)?.clientId ?? null;
      const mayTurnOff = kept !== null;
      return {
        provider,
        source: chosen ? ('environment' as const) : ('settings' as const),
        clientId,
        directory: (chosen ?? kept)?.directory ?? null,
        callbackUrl: callbackUrlOf(ctx, provider),
        secretUnreadable: kept !== null && (await openSaved(kept)) === undefined,
        losingMfa: mayTurnOff ? await countLosingMfa(ctx, actor, provider) : 0,
        keepsOwnMfa:
          mayTurnOff &&
          needsProviderForMfa(actor.mfaState, actor.mfaRole, provider, actor.availableProviders),
      };
    }),
  );
}

/**
 * The checks every change to a provider starts with.
 *
 * @param actor - The acting user; needs `staff:manage`.
 * @param provider - The provider.
 * @param environment - The credentials the server's environment gives.
 * @throws {ServiceError} `conflict` when the environment chooses the provider's credentials,
 *   `confirmation_required` without a recent confirmation.
 */
function assertMayChange(
  actor: Actor,
  provider: OAuthProvider,
  environment: CredentialsByProvider,
): void {
  if (environment[provider]) {
    throw new ServiceError('conflict', 'errors.signInProviders.fromEnvironment');
  }
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.signInProviders.confirmationRequired');
  }
}

/**
 * Saves a provider's credentials, which turns its sign-in on, once the
 * provider has accepted them. Staff Admins only, with their second step from
 * the last 15 minutes, while the environment doesn't choose them. Recorded
 * in the audit log with the provider, and whether it stopped
 * being for one directory's accounts only, and told to every staff Admin.
 * The check takes seconds, so a saved secret is kept only while it's still
 * the one that was tried: a provider turned off meanwhile stays off, and a
 * newer secret isn't replaced by the old one.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The form, as sent.
 * @param environment - The credentials the server's environment gives.
 * @param check - Checks credentials with their provider (`checkProviderCredentials`).
 * @throws {ServiceError} `conflict` when the environment chooses them or the saved secret it would
 *   keep changed meanwhile, `confirmation_required`
 *   without a recent confirmation, `rate_limited`, `forbidden` when the actor stopped being a staff
 *   Admin meanwhile, or `invalid` when the secret is needed or the
 *   provider doesn't accept them.
 * @throws {ZodError} When the form doesn't pass its schema.
 */
export async function saveSignInProvider(
  ctx: ServiceContext,
  actor: Actor,
  input: unknown,
  environment: CredentialsByProvider = environmentCredentials,
  check: CheckProviderCredentials = checkProviderCredentials,
): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const { provider, clientSecret: typed, ...chosen } = signInProviderFormSchema.parse(input);
  const { clientId } = chosen;
  assertMayChange(actor, provider, environment);
  await assertRateLimit(
    ctx,
    `sign-in-provider-check:user:${actor.id}`,
    RATE_LIMITS.providerChecksPerUser,
  );
  const key = PROVIDER_SETTINGS[provider];
  const { [key]: stored } = await readSettings(ctx.db, [key]);
  const samePlace = stored?.clientId === clientId;
  const clientSecret = secretToSave({
    typed,
    // Decrypted only when it may be kept.
    saved: !typed && samePlace && stored ? await openSaved(stored) : undefined,
    samePlace,
  });
  if (clientSecret === undefined) {
    throw new ServiceError('invalid', 'errors.signInProviders.secretNeeded');
  }
  const credentials: ProviderCredentials = { ...chosen, clientSecret };
  await checkBeforeSaving(
    checkedName(provider),
    () => check(provider, credentials, callbackUrlOf(ctx, provider)),
    providerCheckFailureOf,
    (failure) => `errors.signInProviders.check.${failure}`,
  );
  const sealed = { ...chosen, clientSecret: await sealSecret(clientSecret) };
  await ctx.db.transaction(async (tx) => {
    // Someone who stopped being a staff Admin during the check saves nothing.
    await assertStillManages(tx, actor, null, 'staff:manage');
    const replaced = await writeSettings(tx, { [key]: sealed });
    const before: ProviderCredentials | null | undefined = replaced[key];
    const keptIsCurrent =
      before?.clientId === stored?.clientId && before?.clientSecret === stored?.clientSecret;
    if (!typed && !keptIsCurrent) {
      throw new ServiceError('conflict', 'errors.signInProviders.changedMeanwhile');
    }
    await recordEvent(
      ctx,
      {
        action: 'sign_in_provider_changed',
        actorUserId: actor.id,
        details: {
          staff: true,
          providerId: provider,
          // The change that lets in more people is told apart from a new secret.
          ...(before?.directory?.only &&
            !credentials.directory?.only && { openedToAnyDirectory: true }),
        },
      },
      tx,
    );
    await tellStaffAdminsOfProviderChange(tx, {
      byUserId: actor.id,
      provider,
      change: before ? 'changed' : 'turned_on',
    });
  });
}

/**
 * Turns a provider's sign-in off and forgets its credentials. People's
 * connected accounts stay, and work again once it's back on; until then
 * nobody signs in with them and their MFA doesn't count. Staff Admins only,
 * with their second step from the last 15 minutes, while the environment
 * doesn't choose the credentials, and not when it would take away the MFA
 * their own role requires: that's read again under their own sign-in lock,
 * so removing their passkey at the same moment can't pass both checks.
 * Recorded and told to every staff Admin. Does nothing when it's off already.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param provider - The provider.
 * @param environment - The credentials the server's environment gives.
 * @throws {ServiceError} `conflict` when the environment chooses them or another change to how the
 *   actor signs in is being made, `confirmation_required` without a recent confirmation, or
 *   `forbidden` when it would take away the actor's own MFA or they aren't a staff Admin any more.
 * @throws {ZodError} For a provider that doesn't exist.
 */
export async function turnOffSignInProvider(
  ctx: ServiceContext,
  actor: Actor,
  provider: unknown,
  environment: CredentialsByProvider = environmentCredentials,
): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const chosen = signInProviderSchema.parse(provider);
  assertMayChange(actor, chosen, environment);
  await withSignInChangeLock(ctx, actor.id, async () => {
    const mfa = await loadMfaContext(ctx.db, actor.id);
    if (mfa && needsProviderForMfa(mfa.state, mfa.mfaRole, chosen, mfa.available)) {
      throw new ServiceError('forbidden', 'errors.signInProviders.keepsYourMfa');
    }
    const key = PROVIDER_SETTINGS[chosen];
    await ctx.db.transaction(async (tx) => {
      await assertStillManages(tx, actor, null, 'staff:manage');
      const before = await writeSettings(tx, { [key]: null });
      if (!before[key]) {
        return;
      }
      await recordEvent(
        ctx,
        {
          action: 'sign_in_provider_turned_off',
          actorUserId: actor.id,
          details: { staff: true, providerId: chosen },
        },
        tx,
      );
      await tellStaffAdminsOfProviderChange(tx, {
        byUserId: actor.id,
        provider: chosen,
        change: 'turned_off',
      });
    });
  });
}
