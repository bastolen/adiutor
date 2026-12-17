/**
 * @file What the keys that stand for a person share, wherever the browser has
 * to name someone whose user ID it may not get: a request's mentions and
 * subscribers (`requests/mention-key.ts`) and the people on a project's tasks
 * (`tasks/person-key.ts`). Each kind is an HMAC of its scope (a company, a
 * project) and the person, with a secret of its own purpose
 * (`derivedSecret`), as long as the editor reads a mention's key; and lists
 * of people named by their key are shown in one order.
 */
import { createHmac } from 'node:crypto';

import { MENTION_KEY_LENGTH } from '@/lib/requests';

import derivedSecret from './derived-secret';

/**
 * The key that stands for a person in a scope. It's the same every time, so
 * a text or a dialog kept in the browser still names them, and it can't be
 * turned back into who they are or used in another scope, or for another
 * purpose. Nothing is stored for it: the server makes the keys of the people
 * who may be named again and compares.
 *
 * @param purpose - What the keys are for, which their secret is worked out for: a name no other
 *   purpose uses, e.g. `adiutor mention keys`.
 * @param scope - Where the key is valid: a company's or a project's ID, or a name of its own.
 * @param userId - The person.
 * @returns Their key there, {@link MENTION_KEY_LENGTH} characters of base64url.
 */
export function scopedPersonKey(purpose: string, scope: string, userId: string): string {
  return createHmac('sha256', derivedSecret(purpose))
    .update(`${scope}:${userId}`)
    .digest('base64url')
    .slice(0, MENTION_KEY_LENGTH);
}

/**
 * The order lists of people named by their key are shown in (who may be
 * mentioned, assigned or subscribed): by name, ignoring case and accents,
 * then by key, so two people with one name keep their places.
 *
 * @param a - One person.
 * @param a.name - Their name.
 * @param a.key - Their key ({@link scopedPersonKey}).
 * @param b - The other.
 * @param b.name - Their name.
 * @param b.key - Their key.
 * @returns A negative number when `a` comes first, a positive one when `b` does.
 */
export function byNameThenKey(
  a: { name: string; key: string },
  b: { name: string; key: string },
): number {
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.key.localeCompare(b.key);
}
