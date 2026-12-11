/**
 * @file What becomes of a mail that reaches the mailbox for replies: added
 * to its request, refused (its person is told why, at their account's own
 * address), held until its person confirms it (a mail to the plain address,
 * decision 0075) or set aside without a word (a machine sent it, it answers
 * no reply address and nobody may raise it, or it was taken already). Pure,
 * so client components and emails may import it.
 */

/**
 * What a mail that was taken became: a reply or note, refused (both for a mail
 * that answers a reply address), or held until its person confirms it (a mail
 * to the plain address, decision 0075).
 */
export const INCOMING_MAIL_OUTCOMES = ['added', 'refused', 'held'] as const;

/** What a mail that was taken became. */
export type IncomingMailOutcome = (typeof INCOMING_MAIL_OUTCOMES)[number];

/**
 * Why an emailed reply wasn't added to its request, which the person whose
 * reply address it answered is told (`reply-notice`):
 *
 * - `otherSender`: it came from another address than their account's;
 * - `expired`: the reply address stopped working, 30 days after its email,
 *   or sooner when its person signed out everywhere or changed how they sign
 *   in, or incoming mail was turned off;
 * - `tooBig`: the mail is over 25 MB (`MAIL_MAX_BYTES`);
 * - `empty`: no reply was found above the quoted email;
 * - `onlyFiles`: the mail had files but no text, which a reply needs, as on the page;
 * - `tooLong`: the reply is longer than a reply may be, or the mail's text
 *   too long to look for one in;
 * - `holdsEmail`: the reply holds the email's links that sign its reader in
 *   (`holdsEmailLinks`), so it would show them to everyone on the request;
 * - `mfaRequired`: their role needs MFA they haven't set up;
 * - `cannotReply`: they may no longer reply to the request (or, for a note,
 *   write notes);
 * - `companyDeactivated`: the request's company is deactivated;
 * - `tooMany`: they replied too often in the last hour.
 */
export const REPLY_REFUSALS = [
  'otherSender',
  'expired',
  'tooBig',
  'empty',
  'onlyFiles',
  'tooLong',
  'holdsEmail',
  'mfaRequired',
  'cannotReply',
  'companyDeactivated',
  'tooMany',
] as const;

/** Why an emailed reply wasn't added. */
export type ReplyRefusal = (typeof REPLY_REFUSALS)[number];

/**
 * Whether the notice of a refusal links to the request: not when its person
 * may no longer open it there.
 *
 * @param reason - Why the reply wasn't added.
 * @returns Whether the request's page is worth a link.
 */
export function refusalLinksToRequest(reason: ReplyRefusal): boolean {
  return reason !== 'cannotReply' && reason !== 'companyDeactivated';
}
