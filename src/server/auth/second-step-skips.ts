/**
 * @file Forgets what lets a browser past a user's second step without
 * proving it: trusted devices ("Trust this device" at the code step,
 * `./trusted-devices.ts`) and the links in emails about requests (decision
 * 0036, `./request-links.ts`), and ends what lets a mail act as the user
 * without signing in: the reply addresses of those emails (decision 0072)
 * and the links that raise the user's held mails (decision 0075). All are
 * forgotten together, whenever the
 * user's sessions are ended (signing out everywhere or one device, an
 * Admin's sign-out, an MFA reset, a deactivation, the command line), their
 * password is changed or reset, two-step verification is turned off, or an
 * authenticator app is set up next to email codes.
 */
import { and, eq, gt, isNull, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { heldMail, requestReplyAddress, requestSignInLink } from '@/db/schema';

import { forgetAllTrustedDevices, forgetTrustedDevices } from './trusted-devices';

/**
 * Ends every reply address, so a reply to one is refused as expired, and the
 * link of every held mail (decision 0075), so none can be raised: when
 * everyone is signed out, and when incoming mail is turned off, so turning it
 * on again brings no address or link back.
 *
 * @param db - Database client or transaction (the change's own).
 */
export async function endAllReplyAddresses(db: DatabaseOrTransaction): Promise<void> {
  await db
    .update(requestReplyAddress)
    .set({ expiresAt: sql`now()` })
    .where(gt(requestReplyAddress.expiresAt, sql`now()`));
  await db
    .update(heldMail)
    .set({ expiresAt: sql`now()` })
    .where(and(isNull(heldMail.usedAt), gt(heldMail.expiresAt, sql`now()`)));
}

/**
 * Forgets a user's trusted devices and ends their request links, reply
 * addresses and the links of their held mails (decision 0075). An ended link
 * still names its request on its confirmation page, so signing in another
 * way returns there, a reply to an ended address is refused as expired, with
 * a notice, and an ended held mail's page says it expired, until the hourly
 * `expired-sign-in-data` job deletes them.
 *
 * @param db - Database client or transaction (the change's own).
 * @param userId - The user.
 */
export async function forgetSecondStepSkips(
  db: DatabaseOrTransaction,
  userId: string,
): Promise<void> {
  await forgetTrustedDevices(db, userId);
  await db
    .update(requestSignInLink)
    .set({ expiresAt: sql`now()` })
    .where(and(eq(requestSignInLink.userId, userId), gt(requestSignInLink.expiresAt, sql`now()`)));
  await db
    .update(requestReplyAddress)
    .set({ expiresAt: sql`now()` })
    .where(
      and(eq(requestReplyAddress.userId, userId), gt(requestReplyAddress.expiresAt, sql`now()`)),
    );
  await db
    .update(heldMail)
    .set({ expiresAt: sql`now()` })
    .where(
      and(eq(heldMail.userId, userId), isNull(heldMail.usedAt), gt(heldMail.expiresAt, sql`now()`)),
    );
}

/**
 * Forgets every user's trusted devices and ends every request link, reply
 * address and held mail's link, when everyone is signed out after a suspected leak
 * (`revokeAllSessions`).
 *
 * @param db - Database client or transaction.
 */
export async function forgetAllSecondStepSkips(db: DatabaseOrTransaction): Promise<void> {
  await forgetAllTrustedDevices(db);
  await db
    .update(requestSignInLink)
    .set({ expiresAt: sql`now()` })
    .where(gt(requestSignInLink.expiresAt, sql`now()`));
  await endAllReplyAddresses(db);
}
