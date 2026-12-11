/**
 * @file Sends the queued news about requests (`requestUpdateJob`): one
 * email for everything queued for one person about one request, in their
 * language, or one delivery for everything queued for one webhook about one
 * request (`deliverWebhookNews` in `src/server/webhooks`, decision 0046).
 * What the email may show is read when it's sent (`readRequestUpdate`), so
 * someone who is no longer on the request or can no longer read it gets
 * nothing (a staff member told of a new request needn't be on it), and their
 * jobs are skipped. Its links sign
 * the reader in and open the request (`createRequestLink`, decision 0036) at
 * the first news it tells of (`RequestUpdate.anchor`, which the browser keeps
 * through the link's redirect, and the link names the entry, which it passes
 * on in the query),
 * and an email that tells someone at the company of a solution they may
 * answer gets its own Approve and Deny links (`createAnswerLink`, decision
 * 0033), all made as it's sent. An email that tells someone at the company
 * their request is done, while they may rate it, links one to five stars
 * (`RequestUpdate.rateable`, decision 0079): the same request link, naming
 * the stars (`?rate=`) and the rating's anchor, so the request opens its
 * rating dialog with them chosen. Every email about a request belongs to the
 * request's thread (`requestThreadId`), so mail apps show them together.
 * While incoming mail is set up (`activeReplyAddress`), an email the reader
 * may answer (`RequestUpdate.replyAs`) gets a reply address of its own
 * (`createReplyAddress`), as its `Reply-To` and in its `Message-ID`
 * (`replyMessageId`), so a reply to it is added to the request. A
 * mail problem throws, so the batch is tried
 * again later with whatever was queued for it meanwhile (and new links: the
 * old ones were never sent, and expire).
 */
import { requestUpdateEmail } from '@/emails/request-update';
import { newMessageId, replyMessageId, requestThreadId } from '@/lib/email-ids';
import { replyAddressFor } from '@/lib/incoming-mail';
import { answerLinkPath, entryIdOf, RATING_ANCHOR, RATING_STARS } from '@/lib/requests';
import { requestLinkPath } from '@/lib/sign-in/request-link';

import { createRequestLink } from '../../auth/request-links';
import { loadEmailBrand } from '../../branding';
import { activeReplyAddress } from '../../incoming-mail';
import { isWebhookNews, REQUEST_UPDATES_GROUP, requestUpdateJob } from '../../queue';
import recipientLocale from '../../recipient-locale';
import { createAnswerLink, createReplyAddress, readRequestUpdate } from '../../requests';
import { deliverWebhookNews } from '../../webhooks';
import { batchedJobRunner, defineJobBatch } from '../define';

/** The kind of the queued news about requests, for the runner: its batch runs its jobs. */
export const requestUpdateRunner = batchedJobRunner(requestUpdateJob);

/** The batch of the emails about requests: the jobs of one person and request make one email. */
export const requestUpdatesBatch = defineJobBatch({
  group: REQUEST_UPDATES_GROUP,
  /**
   * Sends one email for the jobs of one person about one request.
   *
   * @param ctx - Service context.
   * @param jobs - The jobs of one batch key.
   * @returns The jobs that were skipped: all of them when the person gets no email.
   */
  run: async (ctx, jobs) => {
    const payloads = jobs.flatMap((job) => {
      const payload = requestUpdateJob.read(job);
      return payload ? [{ jobId: job.id, payload }] : [];
    });
    // A webhook's news goes out as one delivery (decision 0046); a person's as one email.
    const forWebhook = payloads.flatMap(({ jobId, payload }) =>
      isWebhookNews(payload) ? [{ jobId, ...payload }] : [],
    );
    if (forWebhook.length > 0) {
      const { skipped } = await deliverWebhookNews(ctx, forWebhook);
      const others = payloads.filter(({ payload }) => !isWebhookNews(payload));
      return { skipped: [...skipped, ...others.map(({ jobId }) => jobId)] };
    }
    const news = payloads.flatMap(({ jobId, payload }) =>
      isWebhookNews(payload) ? [] : [{ jobId, ...payload }],
    );
    const [first] = news;
    const update = first
      ? await readRequestUpdate(
          ctx,
          { requestId: first.requestId, userId: first.userId },
          // One key is one request and one person: news about another would be a mistake.
          news.filter(
            ({ requestId, userId }) => requestId === first.requestId && userId === first.userId,
          ),
        )
      : null;
    if (first === undefined || update === null) {
      return { skipped: jobs.map(({ id }) => id) };
    }
    const linkToken = await createRequestLink(ctx.db, {
      userId: first.userId,
      requestId: first.requestId,
    });
    const answerToken = update.answerable
      ? await createAnswerLink(ctx.db, {
          requestId: first.requestId,
          userId: first.userId,
          proposalEntryId: update.answerable.proposalEntryId,
        })
      : null;
    // A reply address only while incoming mail is set up, for a reader who may answer.
    const replyAddress = update.replyAs ? await activeReplyAddress(ctx.db) : null;
    const reply =
      update.replyAs && replyAddress
        ? {
            as: update.replyAs,
            address: replyAddress,
            token: await createReplyAddress(ctx.db, {
              userId: first.userId,
              requestId: first.requestId,
              asNote: update.replyAs === 'note',
            }),
          }
        : null;
    const email = await requestUpdateEmail(update.recipient.email, {
      appUrl: ctx.baseUrl,
      brand: await loadEmailBrand(ctx.db),
      locale: await recipientLocale(ctx, update.recipient.locale),
      reference: update.request.reference,
      title: update.request.title,
      companyName: update.request.companyName,
      // The reader's own link that signs them in, opening the request at the first news the email
      // tells of: the browser keeps the anchor through the link's redirect.
      url: `${ctx.baseUrl}${requestLinkPath(linkToken, { entry: entryIdOf(update.anchor) })}${
        update.anchor ? `#${update.anchor}` : ''
      }`,
      role: update.role,
      audience: update.audience,
      items: update.items,
      ...(answerToken !== null && {
        answerLinks: {
          approve: `${ctx.baseUrl}${answerLinkPath(answerToken, 'approve')}`,
          deny: `${ctx.baseUrl}${answerLinkPath(answerToken, 'deny')}`,
        },
      }),
      // The same link, naming the stars: the request opens its rating dialog with them chosen.
      ...(update.rateable && {
        rateLinks: RATING_STARS.map(
          (stars) =>
            `${ctx.baseUrl}${requestLinkPath(linkToken, { rate: String(stars) })}#${RATING_ANCHOR}`,
        ),
      }),
      ...(reply && { replyAs: reply.as }),
    });
    // Every email about the request is in its thread, so mail apps show them together. One with
    // a reply address names its token in its ID too, so a reply to the plain address is found.
    // It's marked as sent by a machine, so no out-of-office reply answers it as the person.
    await ctx.sendEmail({
      ...email,
      automatic: true,
      messageId: reply ? replyMessageId(reply.token, ctx.baseUrl) : newMessageId(ctx.baseUrl),
      thread: requestThreadId(first.requestId, ctx.baseUrl),
      ...(reply && { replyTo: replyAddressFor(reply.address, reply.token) }),
    });
    return { skipped: update.skipped };
  },
});
