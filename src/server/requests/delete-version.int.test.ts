/**
 * @file Integration tests for deleting an earlier version of a request's
 * text for good (decision 0099): its text goes and the version keeps its
 * place, so an edit is still checked against how many there are; the text as
 * it is now stays; it's of this request only, once, and with a recent
 * confirmation. Which roles may do it is in the authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { apiIdempotency, requestTextVersion } from '@/db/schema';
import { defined } from '@/lib/defined';

import {
  actorFor,
  auditEvents,
  createCompany,
  enableTwoFactor,
  memberActor,
  minutesAgo,
  staffActor,
  storeApiToken,
} from '../../../tests/integration/helpers';
import deleteRequestTextVersion from './delete-version';
import { getRequest } from './detail';
import { editReply, editRequestDescription } from './edits';
import replyToRequest from './reply';
import { ctx, db, entriesOf, storeRequest } from './test-helpers';

/**
 * A request whose description was edited twice, from one that holds a
 * password.
 *
 * @returns Its company, the person who edited it, the request and its versions, oldest first.
 */
async function editedRequest() {
  const company = await createCompany(db);
  const client = await memberActor(db, company.id, 'client');
  const row = await storeRequest(company.id, {
    createdBy: client.id,
    description: 'The password is swordfish.',
  });
  await editRequestDescription(ctx, client, { request: row.id, text: 'The printer.', edits: 0 });
  await editRequestDescription(ctx, client, { request: row.id, text: 'The scanner.', edits: 1 });
  const versions = await db
    .select({ id: requestTextVersion.id, body: requestTextVersion.body })
    .from(requestTextVersion)
    .where(eq(requestTextVersion.requestId, row.id))
    .orderBy(asc(requestTextVersion.id));
  return { company, client, row, versions };
}

describe('deleteRequestTextVersion', () => {
  it('empties that version only, and says so to the staff', async () => {
    const { company, client, row, versions } = await editedRequest();
    const admin = await staffActor(db, 'platform_admin');
    const first = defined(versions[0], 'the first version');
    expect(first.body).toContain('swordfish');
    // What the API answered to its raise, kept for a call sent again.
    await db.insert(apiIdempotency).values({
      tokenId: await storeApiToken(db, client.id),
      key: 'raise',
      requestHash: 'raise',
      status: 201,
      response: { data: { id: row.id, description: first.body } },
    });

    await deleteRequestTextVersion(ctx, admin, { request: String(row.number), version: first.id });

    const { description } = await getRequest(ctx, admin, String(row.number));
    expect(description.text).toBe('The scanner.');
    expect(description.versions).toMatchObject([
      { text: 'The printer.', deleted: false },
      { id: first.id, text: '', deleted: true, editedBy: { name: client.name } },
    ]);
    expect(
      await db
        .select({ status: apiIdempotency.status, response: apiIdempotency.response })
        .from(apiIdempotency),
    ).toEqual([{ status: 0, response: null }]);
    // Someone at the company still reads that it was edited, and no more.
    const theirs = await getRequest(ctx, client, String(row.number));
    expect(theirs.description.versions).toBeUndefined();
    expect(theirs.description.editedAt).toEqual(description.editedAt);
    expect(await auditEvents(db, { action: 'text_version_deleted' })).toEqual([
      expect.objectContaining({
        actorUserId: admin.id,
        companyId: company.id,
        details: { request: row.number },
      }),
    ]);
    // It's no part of the request's history.
    expect(await entriesOf(row.id)).toEqual([]);
  });

  it('leaves what an edit is checked against as it was', async () => {
    const { client, row, versions } = await editedRequest();
    const admin = await staffActor(db, 'platform_admin');
    await deleteRequestTextVersion(ctx, admin, {
      request: row.id,
      version: defined(versions[0], 'the first version').id,
    });

    // An edit from before the last one is still refused, and one from now goes through.
    await expect(
      editRequestDescription(ctx, client, { request: row.id, text: 'Neither.', edits: 1 }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await editRequestDescription(ctx, client, { request: row.id, text: 'Both.', edits: 2 });
    expect((await getRequest(ctx, client, String(row.number))).description.text).toBe('Both.');
  });

  it('deletes a reply’s version too', async () => {
    const { client, row } = await editedRequest();
    const admin = await staffActor(db, 'platform_admin');
    await replyToRequest(ctx, client, { request: row.id, body: 'It is swordfish.' });
    const reply = defined((await entriesOf(row.id))[0], 'the reply');
    await editReply(ctx, client, {
      request: row.id,
      entry: reply.id,
      text: 'Never mind.',
      edits: 0,
    });
    const [version] = await db
      .select({ id: requestTextVersion.id })
      .from(requestTextVersion)
      .where(eq(requestTextVersion.entryId, reply.id));

    await deleteRequestTextVersion(ctx, admin, {
      request: row.id,
      version: defined(version, 'the reply’s version').id,
    });

    const entry = (await getRequest(ctx, admin, String(row.number))).entries.find(
      ({ id }) => id === reply.id,
    );
    expect(entry?.body).toMatchObject({
      text: 'Never mind.',
      versions: [{ text: '', deleted: true }],
    });
  });

  it('refuses one that was deleted already, another request’s, and what isn’t a version', async () => {
    const { company, row, versions } = await editedRequest();
    const admin = await staffActor(db, 'platform_admin');
    const other = await storeRequest(company.id);
    const version = defined(versions[0], 'the first version').id;

    await expect(
      deleteRequestTextVersion(ctx, admin, { request: other.id, version }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      deleteRequestTextVersion(ctx, admin, { request: row.id, version: 'first' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await deleteRequestTextVersion(ctx, admin, { request: row.id, version });
    await expect(
      deleteRequestTextVersion(ctx, admin, { request: row.id, version }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.deletion.versionGone' });
    expect(await auditEvents(db, { action: 'text_version_deleted' })).toHaveLength(1);
  });

  it('asks for a confirmation with the second step from the last 15 minutes', async () => {
    const { row, versions } = await editedRequest();
    const { id } = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, id);

    await expect(
      deleteRequestTextVersion(ctx, await actorFor(db, id, { confirmedAt: minutesAgo(16) }), {
        request: row.id,
        version: defined(versions[0], 'the first version').id,
      }),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
  });
});
