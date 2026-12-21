/**
 * @file The test email that goes to the staff Admin who asks for it: written
 * here for a mail server that's tried before it's saved (`./settings.ts`).
 */
import { eq } from 'drizzle-orm';

import { user } from '@/db/schema';
import { smtpTestEmail, type SmtpTestPurpose } from '@/emails/smtp-test';
import type { Email } from '@/lib/email';

import type { Actor } from '../actor';
import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import recipientLocale from '../recipient-locale';

/**
 * Writes the test email, to the actor's own address and in their language.
 *
 * @param ctx - Service context.
 * @param actor - The staff Admin.
 * @param server - The mail server it goes through, as `host:port`.
 * @param purpose - Whether the mail server is being saved, or is the one in use.
 * @returns The email.
 */
export async function testEmailTo(
  ctx: ServiceContext,
  actor: Actor,
  server: string,
  purpose: SmtpTestPurpose,
): Promise<Email> {
  const [own] = await ctx.db
    .select({ email: user.email, locale: user.locale })
    .from(user)
    .where(eq(user.id, actor.id));
  return smtpTestEmail(own?.email ?? actor.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, own?.locale),
    server,
    purpose,
    url: `${ctx.baseUrl}/admin/settings#email-settings`,
    brand: await loadEmailBrand(ctx.db),
  });
}
