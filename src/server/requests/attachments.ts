/**
 * @file A request's side of its attached files (decision 0044): who may
 * upload a file for a request's text at all (whoever may write requests
 * somewhere), who reads a request's file (whoever reads its text), and
 * removing one (the staff who work on requests). Storing, claiming and
 * serving the files is the attachments module's (`src/server/attachments/`);
 * `src/server/attachment-access.ts` asks this side about a request's files.
 */
import { and, eq, isNull } from 'drizzle-orm';

import type { Database } from '@/db';
import { requestAttachment, requestEntry } from '@/db/schema';
import { getInternalRequestPermissions } from '@/lib/authz/permissions';
import { type RequestEntryKind, STAFF_ONLY_ENTRY_KINDS } from '@/lib/requests';
import { idSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import { deleteRemovedFile } from '../attachments';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import { getRequestAccess } from './access';
import { assertChangeLimit, CHANGE_MOMENT, changeRequest, requestToChange } from './change';
import { listRequestCompanies } from './list';

/**
 * Whether someone may write requests somewhere, so may upload a file for a
 * request's text: in a company where they may raise one, or the staff's
 * internal requests. Each text's service checks its own permission when it
 * claims the file.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether they may.
 */
export async function mayAttachToRequests(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  return (
    getInternalRequestPermissions(actor).has('requests:contribute') ||
    (await listRequestCompanies(ctx, actor)).some((company) => company.canRaise)
  );
}

/**
 * Whether a reader may read a file on a request's text: whoever reads the
 * request (`getRequestAccess`: the company's people while it's active, and
 * the staff), and for an internal note's file, the readers of notes
 * (`requests:view-internal`). A request the reader may not see answers
 * `false`, like a file that isn't there.
 *
 * @param db - The database (the pool: the request's access is read side by side).
 * @param actor - The reader.
 * @param text - The text the file is on.
 * @param text.requestId - Its request.
 * @param text.entryId - Its reply or note; `null` for the description.
 * @returns Whether they may read it.
 */
export async function mayReadRequestFile(
  db: Database,
  actor: Actor,
  text: { requestId: string; entryId: string | null },
): Promise<boolean> {
  const access = await getRequestAccess(db, actor, text.requestId).catch((error: unknown) => {
    if (error instanceof ServiceError && error.code === 'not_found') {
      return null;
    }
    throw error;
  });
  if (!access) {
    return false;
  }
  if (text.entryId === null || access.permissions.has('requests:view-internal')) {
    return true;
  }
  const [entry] = await db
    .select({ kind: requestEntry.kind })
    .from(requestEntry)
    .where(and(eq(requestEntry.id, text.entryId), eq(requestEntry.requestId, text.requestId)));
  return (
    entry !== undefined &&
    !(STAFF_ONLY_ENTRY_KINDS as readonly RequestEntryKind[]).includes(entry.kind)
  );
}

/**
 * Removes a file attached to a request's text: only the staff who work on
 * requests (`mayRemoveAttachment`), at any time, on any text they can read,
 * a note's too. Its row stays as the mark that says who removed it and when
 * (with the staff member signed in as them, if one was: request work,
 * decision 0028), and its file is deleted once that's saved. Nobody is told,
 * and the request's last activity doesn't move: it tidies what's there.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.attachment - The file's ID.
 * @returns The removed file's name.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request or the file isn't one of its own that
 *   isn't removed yet, `forbidden` without `requests:manage`, `invalid` when the company is
 *   deactivated, `rate_limited` past `RATE_LIMITS.requestChangesPerUser`.
 */
export async function removeAttachment(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; attachment: string },
): Promise<{ name: string }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const id = idSchema.safeParse(input.attachment);
  if (!id.success) {
    throw notFoundError();
  }
  await assertChangeLimit(ctx, actor);
  const work = signedInAsWork(actor);
  const removed = await changeRequest(ctx, actor, access, 'requests:manage', async (tx, locked) => {
    const [row] = await tx
      .update(requestAttachment)
      .set({
        removedAt: CHANGE_MOMENT,
        removedBy: actor.id,
        removedSignedInAs: work.signedInAs,
        removedSignedInAsStaffId: work.signedInAsStaffId,
      })
      .where(
        and(
          eq(requestAttachment.id, id.data),
          eq(requestAttachment.requestId, locked.id),
          isNull(requestAttachment.removedAt),
        ),
      )
      .returning({ id: requestAttachment.id, name: requestAttachment.name });
    if (!row) {
      throw notFoundError();
    }
    return row;
  });
  // Once the removal is saved, so a file is never gone while its tile still links to it.
  await deleteRemovedFile(ctx, removed.id);
  return { name: removed.name };
}
