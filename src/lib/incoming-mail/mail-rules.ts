/**
 * @file The rules for a mail that reaches the mailbox replies by email are
 * read from, as pure functions of what was read from it: whether a machine
 * sent it (an auto-reply, a bounce, a delivery report or a list's mail, which
 * is set aside without a word, so two machines never answer each other), and
 * which reply address it answers (the token after the plus in an address it
 * went to, or in the `Message-ID` of the email it answers).
 */
import { REPLY_TOKEN_PATTERN } from './addresses';

/** The largest mail that's read: 25 MB. A larger one is set aside, and its person told. */
export const MAIL_MAX_BYTES = 25 * 1024 * 1024;

/**
 * How much of a mail is read first: its first 64 KB, for the headers that
 * say whose reply it is. Only a mail they name a working reply address in, or
 * whose headers don't end within them ({@link headerEndsWithin}), is
 * downloaded whole; of a larger one, this is all that's read, so its person
 * is told it wasn't added.
 */
export const MAIL_HEAD_BYTES = 64 * 1024;

/**
 * Whether the start of a mail holds all of its headers: the empty line that
 * ends them, with either kind of line ending. A folded header line starts
 * with a space or a tab, so an empty line is never inside the headers. When
 * it's missing, a mail's long trace headers can push the address it went to
 * past the start, so the start alone can't say whose reply it is.
 *
 * @param start - The mail's start, as read first (`MAIL_HEAD_BYTES`).
 * @returns Whether its headers end within it.
 */
export function headerEndsWithin(start: Buffer): boolean {
  return start.includes('\r\n\r\n') || start.includes('\n\n');
}

/** How many mails one run of the job reads at most; the rest wait for the next tick. */
export const MAILS_PER_RUN = 20;

/**
 * How many times the job starts on a mail before it moves it to the
 * Processed folder unread: one whose download runs out of time, or that
 * fails every time it's taken, would otherwise hold up every mail behind it.
 */
export const MAX_MAIL_ATTEMPTS = 3;

/**
 * The headers of a mail that tell a machine sent it, by their lowercase
 * name, each with every value it was given (raw, unfolded and trimmed).
 */
export type MailHeaders = ReadonlyMap<string, readonly string[]>;

/** `Precedence` values that mean nobody wrote the mail to answer it. */
const AUTOMATIC_PRECEDENCES: ReadonlySet<string> = new Set(['bulk', 'junk', 'list', 'auto_reply']);

/**
 * A header's first value, lowercased, without its parameters
 * (`auto-replied; owner-email=…` is `auto-replied`).
 *
 * @param headers - The mail's headers.
 * @param name - The header's lowercase name.
 * @returns Its value, or `undefined` when the mail has none.
 */
function firstValue(headers: MailHeaders, name: string): string | undefined {
  const [value] = headers.get(name) ?? [];
  return value?.split(';')[0]?.trim().toLowerCase();
}

/**
 * Whether a machine sent the mail rather than a person answering an email:
 * an `Auto-Submitted` other than `no` (RFC 3834), a `Precedence` of bulk,
 * junk, list or auto_reply, `X-Autoreply` or `X-Autorespond`, a list's
 * `List-Id`, an empty `Return-Path` (a bounce), or a report
 * (`multipart/report`: a delivery or read report).
 *
 * @param headers - The mail's headers.
 * @returns Whether to set it aside without a word.
 */
export function isAutomaticMail(headers: MailHeaders): boolean {
  const autoSubmitted = firstValue(headers, 'auto-submitted');
  const precedence = firstValue(headers, 'precedence');
  return (
    (autoSubmitted !== undefined && autoSubmitted !== 'no') ||
    (precedence !== undefined && AUTOMATIC_PRECEDENCES.has(precedence)) ||
    headers.has('x-autoreply') ||
    headers.has('x-autorespond') ||
    headers.has('list-id') ||
    firstValue(headers, 'return-path') === '<>' ||
    firstValue(headers, 'content-type') === 'multipart/report'
  );
}

/**
 * The token of the reply address an address is, for the saved reply
 * address: the same local part and domain (in any case, as some mail servers
 * change it), with the token after a plus.
 *
 * @param address - An address the mail went to.
 * @param replyAddress - The saved reply address.
 * @returns The token, or `null` when the address isn't a reply address.
 */
function tokenOfAddress(address: string, replyAddress: string): string | null {
  const at = replyAddress.lastIndexOf('@');
  const local = replyAddress.slice(0, at).toLowerCase();
  const domain = replyAddress.slice(at).toLowerCase();
  const given = address.trim().toLowerCase();
  const prefix = `${local}+`;
  if (!given.startsWith(prefix) || !given.endsWith(domain)) {
    return null;
  }
  const token = given.slice(prefix.length, given.length - domain.length);
  return REPLY_TOKEN_PATTERN.test(token) ? token : null;
}

/**
 * The token of a reply address's `Message-ID` (`replyMessageId`):
 * `<reply.<token>@host>` on the app's host.
 *
 * @param messageId - A `Message-ID` the mail answers.
 * @param host - The app's host name.
 * @returns The token, or `null` when it isn't one.
 */
function tokenOfMessageId(messageId: string, host: string): string | null {
  const given = messageId.trim().toLowerCase();
  const prefix = '<reply.';
  const suffix = `@${host.toLowerCase()}>`;
  if (!given.startsWith(prefix) || !given.endsWith(suffix)) {
    return null;
  }
  const token = given.slice(prefix.length, given.length - suffix.length);
  return REPLY_TOKEN_PATTERN.test(token) ? token : null;
}

/**
 * The reply address a mail answers: the token in an address it went to, or,
 * for a reply sent to the plain reply address (some mail apps reply to an
 * address they knew before), in the `Message-ID` of the email it answers
 * directly. The token is what's checked; finding it decides nothing by itself.
 *
 * @param mail - What the mail went to and what it answers.
 * @param mail.recipients - The addresses it went to (`To`, `Cc`, `Delivered-To`, ...).
 * @param mail.answers - The `Message-ID` of the email it answers directly (`readMail` gives no
 *   other), first.
 * @param replyAddress - The saved reply address.
 * @param host - The app's host name, which reply `Message-ID`s end in.
 * @returns The token, or `null` when the mail answers no reply address.
 */
export function replyTokenOf(
  mail: { recipients: readonly string[]; answers: readonly string[] },
  replyAddress: string,
  host: string,
): string | null {
  for (const address of mail.recipients) {
    const token = tokenOfAddress(address, replyAddress);
    if (token) {
      return token;
    }
  }
  for (const messageId of mail.answers) {
    const token = tokenOfMessageId(messageId, host);
    if (token) {
      return token;
    }
  }
  return null;
}
