/**
 * @file Tells the staff Admins that signing in with GitHub, Google or Microsoft was set
 * up, changed or turned off in Settings (decision 0096): it decides how
 * people get in, and turning GitHub off ends the second step it gave, so a
 * change made with a stolen session gets noticed. Every active staff Admin
 * is told, the one who made the change too, whose account it may not have
 * been. One queued email per staff Admin (`sign-in-provider-changed`), read
 * when it's sent.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { user } from '@/db/schema';
import { signInProviderChangedEmail } from '@/emails/sign-in-provider-changed';
import { PLATFORM_ADMIN_ROLE } from '@/lib/authz/roles';
import displayName from '@/lib/display-name';
import type { Email } from '@/lib/email';
import { isMfaProvider, PROVIDER_LABELS } from '@/lib/sign-in/oauth-providers';

import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import { queueJobs, signInProviderChangedJob, type SignInProviderChangedPayload } from '../queue';
import recipientLocale from '../recipient-locale';

/**
 * One staff Admin's email about the change, read now: the recipient in their
 * own language, who made it by name, in the brand colours (decision 0049).
 *
 * @param ctx - Service context (the database and the app's address).
 * @param payload - Who to tell, who changed which provider, and how.
 * @returns The email, or `null` when the recipient is no longer an active staff Admin.
 */
export async function signInProviderChangedEmailFor(
  ctx: Pick<ServiceContext, 'db' | 'baseUrl'>,
  payload: SignInProviderChangedPayload,
): Promise<Email | null> {
  const { recipientId, byUserId, provider, change } = payload;
  const people = await ctx.db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
      role: user.platformRole,
      deactivatedAt: user.deactivatedAt,
    })
    .from(user)
    .where(inArray(user.id, [recipientId, byUserId]));
  const recipient = people.find((person) => person.id === recipientId);
  const by = people.find((person) => person.id === byUserId);
  if (!recipient || recipient.role !== PLATFORM_ADMIN_ROLE || recipient.deactivatedAt !== null) {
    return null;
  }
  return signInProviderChangedEmail(recipient.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, recipient.locale),
    provider: PROVIDER_LABELS[provider],
    change,
    givesMfa: isMfaProvider(provider),
    byName: by ? displayName(by) : null,
    url: `${ctx.baseUrl}/admin/settings#sign-in-providers`,
    brand: await loadEmailBrand(ctx.db),
  });
}

/**
 * Queues the email to every active staff Admin, the one who made the change
 * too, in the change's transaction, so it's sent once the change has
 * committed and never for one that rolled back.
 *
 * @param tx - The change's transaction.
 * @param change - Who changed which provider, and how.
 */
export async function tellStaffAdminsOfProviderChange(
  tx: DatabaseTransaction,
  change: Omit<SignInProviderChangedPayload, 'recipientId'>,
): Promise<void> {
  const recipients = await tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.platformRole, PLATFORM_ADMIN_ROLE), isNull(user.deactivatedAt)))
    .orderBy(asc(user.id));
  await queueJobs(
    tx,
    signInProviderChangedJob,
    recipients.map(({ id: recipientId }) => ({ ...change, recipientId })),
  );
}
