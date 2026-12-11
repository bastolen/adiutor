/**
 * @file Whether an emailed reply holds the links of the email it answers that
 * sign its reader in or act for them: the link in an email about a request
 * (decision 0036), its Approve and Deny links (decision 0033) and the link
 * that raises a held mail (decision 0075). A mail app
 * that doesn't quote with `>`, or a marker line it broke, can leave the whole
 * email in the reply, and a reply is shown to everyone who reads the request,
 * so such a reply is refused rather than added. Pure, so it's tested without
 * a mailbox.
 */
import { ANSWER_LINK_PATH } from '../requests';
import { REQUEST_LINK_URL_PATH } from '../sign-in/request-link';
import { HELD_MAIL_PATH } from './held-mail';

/**
 * The text as a link checker may have rewritten its links: lowercase, with
 * the slashes and colons it percent-encodes (`%2F`, `%3A`) decoded.
 *
 * @param text - The text.
 * @returns The text to look for links in.
 */
function linkText(text: string): string {
  return text.toLowerCase().replaceAll('%2f', '/').replaceAll('%3a', ':');
}

/**
 * The text as Proofpoint's older link checker writes a link inside its own
 * (`u=https-3A__adiutor.dev_api_auth_request-2Dlink_…`), turned back: each
 * `-XX` its character, each `_` a slash. Only to look for links in.
 *
 * @param text - The text, lowercase.
 * @returns The text with such links written out.
 */
function proofpointText(text: string): string {
  return text
    .replace(/-([0-9a-f]{2})/g, (_match, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replaceAll('_', '/');
}

/**
 * Whether a reply holds one of the app's own sign-in, answer or held-mail links:
 * written out, percent-encoded, or rewritten by Proofpoint's older link
 * checker. A link a mail gateway turned into one of its own that doesn't
 * name it (an ID of the gateway's) can't be told apart; the marker line and
 * the quote keep the email out of most replies.
 *
 * @param text - The reply's text.
 * @param appHost - The app's host (`adiutor.dev`, with its port when it has one).
 * @returns Whether it does.
 */
export function holdsEmailLinks(text: string, appHost: string): boolean {
  const searched = linkText(text);
  const host = appHost.toLowerCase();
  return [searched, proofpointText(searched)].some((form) =>
    [REQUEST_LINK_URL_PATH, `${ANSWER_LINK_PATH}/`, `${HELD_MAIL_PATH}/`].some((path) =>
      form.includes(`${host}${path.toLowerCase()}`),
    ),
  );
}
