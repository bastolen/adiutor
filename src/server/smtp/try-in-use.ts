/**
 * @file Trying the mail server in use, from the setup's server check: a test
 * email to the staff Admin who asks, also through one the server's
 * environment names (`SMTP_URL`), which Settings can't try.
 */
import { env } from '@/lib/env';
import { smtpFailureOf } from '@/lib/smtp';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import checkBeforeSaving from '../check-before-save';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { serverName } from './notice';
import { getSmtpSettings, type SmtpEnvironment } from './settings';
import { testEmailTo } from './test-email';

/**
 * Sends a test email through the mail server in use, as every email goes
 * out, to the actor's own address only. Nothing changes, so it needs no
 * confirmation and records nothing; it shares its limit with the mail
 * servers tried in Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The server's environment.
 * @returns The address it went to.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `conflict` without a
 *   mail server, `rate_limited`, or `invalid` when the mail server fails.
 */
export default async function sendTestEmail(
  ctx: ServiceContext,
  actor: Actor,
  environment: SmtpEnvironment = env,
): Promise<{ to: string }> {
  assertNotSignedInAs(actor);
  const { server } = await getSmtpSettings(ctx, actor, environment);
  if (server.view === null) {
    throw new ServiceError('conflict', 'errors.email.noMailServer');
  }
  await assertRateLimit(ctx, `smtp-test:user:${actor.id}`, RATE_LIMITS.smtpTestsPerUser);
  const email = await testEmailTo(ctx, actor, serverName(server.view), 'checking');
  await checkBeforeSaving(
    'The mail server in use',
    () => ctx.sendEmail(email),
    smtpFailureOf,
    (failure) => `errors.email.check.${failure}`,
  );
  return { to: email.to };
}
