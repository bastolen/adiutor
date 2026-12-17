/**
 * @file The key that stands for a person where the browser has to name
 * someone whose user ID it may not get: in a text that's being written (a
 * mention), on a mention shown to someone who may write in the request (so
 * a copy of it stays one), and in the dialog that changes who is
 * subscribed to a request.
 * Someone at a company never gets a user ID; a key says nothing about who
 * the person is, and is only valid in the company it was made for (or, for
 * an internal request, in the internal requests: decision 0048). It's made
 * as the keys of the people on a project's tasks are, with a purpose of its
 * own (`../person-keys`).
 */
import { scopedPersonKey } from '../person-keys';

/**
 * The order lists of people named by their key are shown in (who may be
 * mentioned, who may be subscribed).
 */
export { byNameThenKey } from '../person-keys';

/**
 * The purpose the keys' secret is worked out for (`derivedSecret`): their
 * own, so a key is never a signature of anything else.
 */
const KEY_PURPOSE = 'adiutor mention keys';

/**
 * Where the keys of an internal request (decision 0048), which has no company,
 * are made: a scope of their own, which no company's ID can be.
 */
const INTERNAL_SCOPE = 'internal';

/**
 * The key that stands for a person in a company, or in the internal
 * requests. It's the same every time, so a text that was kept in the browser
 * still names them, and it can't be turned back into who they are or used in
 * another company. Nothing is stored for it: the server makes the keys of
 * the people who may be named again and compares.
 *
 * @param companyId - The company the text is written in, or the request is in; `null` for an
 *   internal request.
 * @param userId - The person.
 * @returns Their key there.
 */
export default function mentionKey(companyId: string | null, userId: string): string {
  return scopedPersonKey(KEY_PURPOSE, companyId ?? INTERNAL_SCOPE, userId);
}
