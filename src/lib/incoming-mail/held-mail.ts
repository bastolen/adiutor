/**
 * @file The rules for mails held until their person confirms them
 * (decision 0075): a mail to the plain support address, without a working
 * reply address, from the address of an account that may raise requests.
 * Nothing is raised until its person presses the button on the page the
 * link in the email to their account's own address opens, since anyone can
 * write any `From` line. Pure, so client components and emails may import it.
 */
import { HIDDEN_CHARACTER, withoutControlCharacters } from '../character-rules';
import { REQUEST_TITLE_MAX_LENGTH } from '../input-rules';

/** Where the page that confirms a held mail is: public, as its link acts for its person alone. */
export const HELD_MAIL_PATH = '/mail';

/**
 * The address of the page that confirms a held mail.
 *
 * @param token - The token from the email's link.
 * @returns The page's path.
 */
export function heldMailPath(token: string): string {
  return `${HELD_MAIL_PATH}/${encodeURIComponent(token)}`;
}

/** How long the link that confirms a held mail works, in days. */
export const HELD_MAIL_DAYS = 7;

/**
 * How long a held mail is kept once its link expired or was used, in days:
 * its page still says what became of it meanwhile.
 */
export const KEPT_HELD_MAIL_DAYS = 30;

/** What a held mail becomes once it's confirmed: a new request, or a reply to the request its subject names. */
export const HELD_MAIL_KINDS = ['request', 'reply'] as const;

/** What a held mail becomes once it's confirmed. */
export type HeldMailKind = (typeof HELD_MAIL_KINDS)[number];

/**
 * Why a held mail can't be raised, which its page says instead of showing
 * the button:
 *
 * - `tooBig`: the mail is over 25 MB (`MAIL_MAX_BYTES`);
 * - `empty`: it has no text (above a quoted email, when it answers one);
 * - `tooLong`: its text is longer than a request's may be;
 * - `holdsEmail`: its text holds the links of an email that sign its reader
 *   in (`holdsEmailLinks`), which the request would show to everyone on it.
 */
export const HELD_MAIL_PROBLEMS = ['tooBig', 'empty', 'tooLong', 'holdsEmail'] as const;

/** Why a held mail can't be raised. */
export type HeldMailProblem = (typeof HELD_MAIL_PROBLEMS)[number];

/** Every run of white space, the line breaks a folded subject keeps included. */
const WHITE_SPACE = /\s+/g;

/** Every hidden character ({@link HIDDEN_CHARACTER}), to take out of a title. */
const HIDDEN_CHARACTERS = new RegExp(HIDDEN_CHARACTER.source, 'gu');

/**
 * Cleans one line for a title: no control or hidden characters, white space
 * as single spaces, none at either end.
 *
 * @param value - The line.
 * @returns The cleaned line.
 */
function cleanLine(value: string): string {
  return withoutControlCharacters(value, ' ')
    .replace(HIDDEN_CHARACTERS, '')
    .replace(WHITE_SPACE, ' ')
    .trim();
}

/**
 * Cuts a title to the longest a request's may be, without splitting a
 * character written with two UTF-16 units (an emoji).
 *
 * @param value - The cleaned title.
 * @returns At most `REQUEST_TITLE_MAX_LENGTH` units of it.
 */
function cutTitle(value: string): string {
  if (value.length <= REQUEST_TITLE_MAX_LENGTH) {
    return value;
  }
  const cut = value.slice(0, REQUEST_TITLE_MAX_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  // A high surrogate at the end has lost the half that follows it.
  return (last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut).trimEnd();
}

/**
 * Finds the request a held mail's subject names: the first request number
 * in it written with the staff's current prefix, in any case (`AD-1234`,
 * `ad-1234`), standing on its own: not inside a longer word or number
 * (`XAD-12`, `AD-123x` name none). A number with another prefix names no
 * request, as in an address (`parseRequestReference`).
 *
 * @param subject - The mail's subject, as it came; `null` without one.
 * @param prefix - The staff's current prefix, e.g. "AD" (`REQUEST_PREFIX_PATTERN`).
 * @returns The request's number, or `null` when the subject names none.
 */
export function subjectRequestNumber(subject: string | null, prefix: string): number | null {
  if (!subject || !/^[A-Za-z0-9]+$/.test(prefix)) {
    return null;
  }
  // The prefix holds only letters and digits, so it needs no escaping.
  const found = new RegExp(
    `(?<![\\p{L}\\p{N}])${prefix}-([1-9]\\d{0,8})(?![\\p{L}\\p{N}])`,
    'iu',
  ).exec(subject);
  return found?.[1] ? Number(found[1]) : null;
}

/**
 * The title a held mail's request gets: its subject, cleaned, or, without
 * one, the first line of its text; cut to the longest a title may be.
 *
 * @param subject - The mail's subject, as it came; `null` without one.
 * @param text - The mail's text, as it will be raised.
 * @returns The title; empty when the mail has neither a subject nor text.
 */
export function heldTitle(subject: string | null, text: string): string {
  const fromSubject = cleanLine(subject ?? '');
  if (fromSubject !== '') {
    return cutTitle(fromSubject);
  }
  const firstLine = text
    .split('\n')
    .map(cleanLine)
    .find((line) => line !== '');
  return cutTitle(firstLine ?? '');
}
