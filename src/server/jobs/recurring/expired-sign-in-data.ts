/**
 * @file The hourly job that deletes sign-in data nobody can use any more:
 * expired sign-in links, codes and reset tokens, the links in emails about
 * requests that expired or were ended, reply addresses (replies by email)
 * 30 days after they stopped working, held mails (requests raised by email)
 * 30 days after their link expired or was used, and an hour after a run left
 * one unfinished (`heldAt`), expired sessions, and finished rate-limit
 * windows (the app's and Better Auth's). It also clears the title and text of
 * held mails whose link expired. Invitations and invite links are kept as
 * history; their tokens are stored hashed and stop working when they expire.
 */
import { and, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';

import {
  heldMail,
  rateLimit,
  rateLimitBucket,
  requestReplyAddress,
  requestSignInLink,
  session,
  verification,
} from '@/db/schema';
import { EXPIRED_REPLY_ADDRESS_DAYS, KEPT_HELD_MAIL_DAYS } from '@/lib/incoming-mail';

import { defineRecurringJob } from '../define';

/** How long Better Auth's rate-limit rows stay after their last request, in hours. */
const BETTER_AUTH_LIMIT_HOURS = 24;

export default defineRecurringJob({
  name: 'expired-sign-in-data',
  schedule: '0 * * * *',
  /**
   * Deletes the expired rows, and clears the title and text of held mails
   * whose link expired or ended: nothing reads them any more, and the page
   * only says what became of the mail.
   *
   * @param ctx - Service context (only the database is used).
   * @returns How many rows were deleted per kind, and how many held mails were cleared.
   */
  run: async (ctx) => {
    const [
      verifications,
      requestLinks,
      replyAddresses,
      heldMails,
      sessions,
      buckets,
      betterAuthLimits,
    ] = await Promise.all([
      ctx.db
        .delete(verification)
        .where(lt(verification.expiresAt, sql`now()`))
        .returning({ id: verification.id }),
      ctx.db
        .delete(requestSignInLink)
        .where(lt(requestSignInLink.expiresAt, sql`now()`))
        .returning({ id: requestSignInLink.id }),
      ctx.db
        .delete(requestReplyAddress)
        // Kept a while after they stop working, so a late reply is told why it wasn't added.
        .where(
          lt(
            requestReplyAddress.expiresAt,
            sql`now() - make_interval(days => ${EXPIRED_REPLY_ADDRESS_DAYS})`,
          ),
        )
        .returning({ id: requestReplyAddress.id }),
      ctx.db
        .delete(heldMail)
        // Kept a while, so its page still says what became of it; one a stopped run left
        // unfinished (never held, so it has no link), an hour on. Its files' rows stay for the
        // hourly `attachment-files` job, which deletes their files.
        .where(
          or(
            lt(
              sql`coalesce(${heldMail.usedAt}, ${heldMail.expiresAt})`,
              sql`now() - make_interval(days => ${KEPT_HELD_MAIL_DAYS})`,
            ),
            and(isNull(heldMail.heldAt), lt(heldMail.createdAt, sql`now() - interval '1 hour'`)),
          ),
        )
        .returning({ id: heldMail.id }),
      ctx.db
        .delete(session)
        .where(lt(session.expiresAt, sql`now()`))
        .returning({ id: session.id }),
      ctx.db
        .delete(rateLimitBucket)
        .where(lt(rateLimitBucket.resetAt, sql`now()`))
        .returning({ id: rateLimitBucket.id }),
      // Better Auth's windows are at most minutes long; a day without requests means it's done.
      ctx.db
        .delete(rateLimit)
        .where(lt(rateLimit.lastRequest, Date.now() - BETTER_AUTH_LIMIT_HOURS * 60 * 60 * 1000))
        .returning({ id: rateLimit.id }),
    ]);
    // After the deletions, so only the mails still kept are cleared.
    const cleared = await ctx.db
      .update(heldMail)
      .set({ title: null, body: null })
      .where(
        and(
          isNotNull(heldMail.heldAt),
          isNotNull(heldMail.title),
          or(isNotNull(heldMail.usedAt), lt(heldMail.expiresAt, sql`now()`)),
        ),
      )
      .returning({ id: heldMail.id });
    return {
      summary: {
        verifications: verifications.length,
        requestLinks: requestLinks.length,
        replyAddresses: replyAddresses.length,
        heldMails: heldMails.length,
        clearedHeldMails: cleared.length,
        sessions: sessions.length,
        rateLimits: buckets.length + betterAuthLimits.length,
      },
    };
  },
});
