/**
 * @file The type a request raised by email gets (decision 0075): a staff
 * Admin chooses it on the Requests tab of Settings (`setEmailRequestType`),
 * and a held mail is raised with it once its person confirms it
 * (`emailRequestType`). Until one is chosen, or once the chosen one is
 * archived, the first type in the list that isn't archived is given: there's
 * always one, as the last one can't be archived.
 */
import { asc, isNull } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { requestType } from '@/db/schema';
import { requestTypeSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { readSettings, writeSettings } from '../settings';
import { typeToGive } from './types';

/**
 * The type a request raised by email gets now: the chosen one while it isn't
 * archived, else the first in the list that isn't.
 *
 * @param db - Database client or transaction.
 * @returns The type's key; `null` only when every type is archived, which can't happen.
 */
export async function emailRequestType(db: DatabaseOrTransaction): Promise<string | null> {
  const { 'requests.email_type': chosen } = await readSettings(db, ['requests.email_type']);
  const active = await db
    .select({ key: requestType.key })
    .from(requestType)
    .where(isNull(requestType.archivedAt))
    .orderBy(asc(requestType.position));
  return active.find(({ key }) => key === chosen)?.key ?? active[0]?.key ?? null;
}

/**
 * Chooses the type a request raised by email gets. Not a security change, so
 * no audit event, like the prefix of request numbers.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, and isn't signed in as someone.
 * @param type - The type's key, as the form sent it: one that exists and isn't archived.
 * @returns The saved key.
 * @throws {ServiceError} `signed_in_as`, `forbidden` without `staff:manage`, or `invalid` when
 *   there's no such type or it's archived (`errors.requestTypes.unavailable`).
 * @throws {ZodError} When the key isn't one in form.
 */
export async function setEmailRequestType(
  ctx: ServiceContext,
  actor: Actor,
  type: unknown,
): Promise<string> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const parsed = requestTypeSchema.parse(type);
  return ctx.db.transaction(async (tx) => {
    const { key } = await typeToGive(tx, parsed);
    await writeSettings(tx, { 'requests.email_type': key });
    return key;
  });
}
