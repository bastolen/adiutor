/**
 * @file Integration tests for deleting a request for good (decision 0099):
 * nothing that was written on it is left anywhere in the database, its
 * number and the audit event aside; its logged time stays without the
 * request or what was done, so balances and the hours report don't change;
 * its files are noted for the job; its deliveries lose it and stop; other
 * requests keep standing; the number typed must be its own; and it asks for
 * a recent confirmation. Changes made at the same moment take turns. Which
 * roles may do it is in the authorization matrix.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  apiIdempotency,
  company as companyTable,
  deletedFile,
  heldMail,
  heldMailFile,
  queuedJob,
  request,
  requestAttachment,
  requestTime,
  webhookDelivery,
} from '@/db/schema';

import {
  actorFor,
  atTheSameMoment,
  auditEvents,
  createCompany,
  enableTwoFactor,
  fillRateLimitBucket,
  memberActor,
  minutesAgo,
  staffActor,
  storeApiToken,
  storeAttachment,
  storeBundle,
  storeRequestTags,
  storeTag,
  storeTime,
  storeWebhook,
} from '../../../tests/integration/helpers';
import { exportTime, getCompanyHours, getHoursReport, listCompanyTime } from '../hours';
import { RATE_LIMITS } from '../rate-limit';
import type { RequestRow } from './access';
import deleteRequest from './delete';
import { getRequest } from './detail';
import { editRequestDescription } from './edits';
import { linkRequests } from './links';
import mergeRequest from './merge';
import addNote from './notes';
import replyToRequest from './reply';
import {
  ctx,
  db,
  logTestTime,
  sent,
  storage,
  storeAssignees,
  storedRequest,
  storeRequest,
  timeOn,
} from './test-helpers';
import { removeTime } from './time';

/** What's written everywhere on the request that's deleted, to look for afterwards. */
const SECRET = 'swordfish';

/**
 * The tables that hold a text anywhere in one of their rows: every table
 * there is, so one that's added later is looked through too.
 *
 * @param text - What to look for.
 * @returns The names of the tables that hold it.
 */
async function tablesWith(text: string): Promise<string[]> {
  const { rows: tables } = await db.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = 'public' order by tablename`,
  );
  const found: string[] = [];
  for (const { name } of tables) {
    // eslint-disable-next-line no-await-in-loop -- one table after the other
    const { rows } = await db.execute<{ there: boolean }>(
      sql`select exists (select 1 from ${sql.identifier(name)} as held where held::text ilike ${`%${text}%`}) as there`,
    );
    if (rows[0]?.there) {
      found.push(name);
    }
  }
  return found;
}

/**
 * What a company's reserved hours and the hours report say, for comparing
 * them before and after.
 *
 * @param companyId - The company.
 * @returns The numbers.
 */
async function hoursOf(companyId: string) {
  const manager = await staffActor(db, 'manager');
  const hours = await getCompanyHours(ctx, manager, { company: companyId });
  const report = await getHoursReport(ctx, manager);
  return {
    balance: hours.balance,
    months: hours.months,
    usage: hours.usage,
    seenEntries: hours.seenEntries,
    report: { months: report.months, internal: report.internal, balances: report.balances.items },
    companies: report.companies.items,
  };
}

describe('deleteRequest', () => {
  it('leaves nothing of what was written on it, anywhere', async () => {
    await timeOn();
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const client = await memberActor(db, company.id, 'client');
    const doomed = await storeRequest(company.id, {
      title: `The ${SECRET} printer`,
      description: `It's called ${SECRET}.`,
      createdBy: client.id,
    });
    const kept = await storeRequest(company.id);
    await storeAssignees(doomed.id, [admin.id]);
    const tag = await storeTag(db);
    await storeRequestTags(db, doomed.id, [tag.id]);
    await replyToRequest(ctx, client, { request: doomed.id, body: `The code is ${SECRET}.` });
    await addNote(ctx, admin, { request: doomed.id, body: `Their ${SECRET} is weak.` });
    await editRequestDescription(ctx, client, {
      request: doomed.id,
      text: `Still ${SECRET}, sorry.`,
      edits: 0,
    });
    await linkRequests(ctx, admin, { request: doomed.id, other: String(kept.number) });
    const time = await logTestTime(admin, doomed.id, { description: `Changed the ${SECRET}.` });
    const file = await storeAttachment(db, storage, {
      requestId: doomed.id,
      uploadedBy: client.id,
      name: `${SECRET}.txt`,
    });
    const [held] = await db
      .insert(heldMail)
      .values({
        userId: client.id,
        kind: 'request',
        title: `The ${SECRET} printer`,
        body: SECRET,
        heldAt: minutesAgo(60),
        usedAt: minutesAgo(50),
        expiresAt: minutesAgo(-60),
        raisedRequestId: doomed.id,
      })
      .returning({ id: heldMail.id });
    await db
      .insert(heldMailFile)
      .values({ heldMailId: held?.id ?? null, name: 'printer.txt', size: 1, position: 0 });
    // What the API answered to its raise and its time, kept for a call sent again.
    const tokenId = await storeApiToken(db, client.id);
    await db.insert(apiIdempotency).values([
      {
        tokenId,
        key: 'raise',
        requestHash: 'raise',
        status: 201,
        response: { data: { id: doomed.id, title: `The ${SECRET} printer` } },
        location: `/api/v1/requests/${String(doomed.number)}`,
      },
      {
        tokenId,
        key: 'time',
        requestHash: 'time',
        status: 201,
        response: { data: { id: time.id, description: `Changed the ${SECRET}.` } },
      },
      {
        tokenId,
        key: 'other',
        requestHash: 'other',
        status: 201,
        response: { data: { id: kept.id } },
      },
    ]);
    // The rows that queue the emails hold IDs only; they're skipped once the request is gone.
    expect(await tablesWith(SECRET)).toEqual([
      'api_idempotency',
      'held_mail',
      'request',
      'request_attachment',
      'request_entry',
      'request_text_version',
      'request_time',
      'request_time_version',
    ]);
    const mailsBefore = sent.length;

    await expect(
      deleteRequest(ctx, admin, {
        request: String(doomed.number),
        confirmNumber: ` ad-${String(doomed.number)} `,
      }),
    ).resolves.toEqual({ number: doomed.number });

    expect(await tablesWith(SECRET)).toEqual([]);
    // Only the jobs that were waiting already still name it, by its ID, and find nothing.
    expect(await tablesWith(doomed.id)).toEqual(['queued_job']);
    expect(await storedRequest(doomed.id)).toBeUndefined();
    await expect(getRequest(ctx, admin, String(doomed.number))).rejects.toMatchObject({
      code: 'not_found',
    });
    // The keys stay, so the same call sent again never raises or logs a second time.
    expect(
      await db
        .select({ key: apiIdempotency.key, status: apiIdempotency.status })
        .from(apiIdempotency)
        .orderBy(apiIdempotency.key),
    ).toEqual([
      { key: 'other', status: 201 },
      { key: 'raise', status: 0 },
      { key: 'time', status: 0 },
    ]);
    // Its file is noted for the job, and the held mail's file has no mail left, so the job finds it.
    expect(await db.select({ id: deletedFile.attachmentId }).from(deletedFile)).toEqual([
      { id: file },
    ]);
    expect(await db.select({ mail: heldMailFile.heldMailId }).from(heldMailFile)).toEqual([
      { mail: null },
    ]);
    // The other request stands, and says it was linked to one that's gone.
    const other = await getRequest(ctx, admin, String(kept.number));
    expect(other.links).toEqual([]);
    expect(other.entries).toHaveLength(1);
    // Nobody is told; the audit log names its number, never its title.
    expect(sent).toHaveLength(mailsBefore);
    expect(await auditEvents(db, { action: 'request_deleted' })).toEqual([
      expect.objectContaining({
        actorUserId: admin.id,
        companyId: company.id,
        details: { request: doomed.number },
      }),
    ]);
  });

  it('keeps its logged time in every balance and report, without what it was for', async () => {
    await timeOn(30);
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const companyAdmin = await memberActor(db, company.id, 'admin');
    await storeBundle(db, company.id);
    const doomed = await storeRequest(company.id);
    const internal = await storeRequest(null);
    const kept = await storeRequest(company.id);
    await logTestTime(admin, doomed.id);
    await logTestTime(admin, doomed.id, { counts: false, shown: true });
    await logTestTime(admin, doomed.id, { counts: false });
    await logTestTime(admin, kept.id, { description: 'Cleaned it.' });
    await storeTime(db, internal.id, admin.id, { counts: false, minutes: 45 });
    const removed = await storeTime(db, doomed.id, admin.id, { removedAt: minutesAgo(5) });
    const before = await hoursOf(company.id);

    await deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) });
    await deleteRequest(ctx, admin, {
      request: internal.id,
      confirmNumber: String(internal.number),
    });

    expect(await hoursOf(company.id)).toEqual(before);
    const rows = await db.select().from(requestTime);
    expect(rows).toHaveLength(5);
    expect(rows.map(({ id }) => id)).not.toContain(removed);
    expect(
      rows
        .filter(({ requestId }) => requestId === null)
        .map(({ deletedFrom, companyId, description, userId }) => ({
          deletedFrom,
          companyId,
          description,
          userId,
        }))
        .toSorted((a, b) => (a.deletedFrom ?? '').localeCompare(b.deletedFrom ?? '')),
    ).toEqual([
      ...Array.from({ length: 3 }, () => ({
        deletedFrom: 'company',
        companyId: company.id,
        description: '',
        userId: admin.id,
      })),
      { deletedFrom: 'internal', companyId: null, description: '', userId: admin.id },
    ]);

    // The lists name no request, and the company still sees only what it saw.
    const staffList = await listCompanyTime(ctx, admin, { company: company.id });
    expect(staffList.time.items.map(({ requestNumber }) => requestNumber).toSorted()).toEqual(
      [kept.number, null, null, null].toSorted(),
    );
    const companyList = await listCompanyTime(ctx, companyAdmin, { company: company.id });
    expect(companyList.time.items).toHaveLength(3);
    const { rows: exported } = await exportTime(ctx, admin);
    expect(exported).toHaveLength(5);
    expect(
      exported.filter(({ requestNumber }) => requestNumber === null).map((row) => row.company),
    ).toEqual(expect.arrayContaining([null, { name: company.name, slug: company.slug }]));
    expect(
      exported.filter(({ requestNumber, seen }) => requestNumber === null && seen),
    ).toHaveLength(2);
  });

  it('takes its webhook deliveries off it, and stops the ones still waiting', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);
    const webhookId = await storeWebhook(db);
    await db.insert(webhookDelivery).values([
      { webhookId, requestId: doomed.id, status: 'pending', nextAttemptAt: minutesAgo(-5) },
      { webhookId, requestId: doomed.id, status: 'delivered', attempts: 1 },
    ]);

    await deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) });

    const deliveries = await db
      .select({
        requestId: webhookDelivery.requestId,
        status: webhookDelivery.status,
        nextAttemptAt: webhookDelivery.nextAttemptAt,
      })
      .from(webhookDelivery)
      .orderBy(webhookDelivery.status);
    expect(deliveries).toEqual([
      { requestId: null, status: 'cancelled', nextAttemptAt: null },
      { requestId: null, status: 'delivered', nextAttemptAt: null },
    ]);
    // Webhooks aren't told of a deletion.
    expect(await db.$count(queuedJob)).toBe(0);
  });

  it('leaves the duplicates merged into it cancelled, merged into nothing', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await mergeRequest(ctx, admin, { request: duplicate.id, into: String(original.number) });

    await deleteRequest(ctx, admin, {
      request: original.id,
      confirmNumber: String(original.number),
    });

    expect(await storedRequest(duplicate.id)).toMatchObject({
      status: 'cancelled',
      mergedIntoId: null,
    });
  });

  it('deletes one at a deactivated company, and one that’s done', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id, { status: 'done' });
    await db
      .update(companyTable)
      .set({ deactivatedAt: new Date() })
      .where(eq(companyTable.id, company.id));

    await deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) });

    expect(await storedRequest(doomed.id)).toBeUndefined();
  });

  it('refuses another number than its own, and deletes nothing', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);
    const other = await storeRequest(company.id);

    for (const confirmNumber of [String(other.number), `XX-${String(doomed.number)}`, 'yes']) {
      // eslint-disable-next-line no-await-in-loop -- one try after the other
      await expect(
        deleteRequest(ctx, admin, { request: doomed.id, confirmNumber }),
      ).rejects.toMatchObject({ code: 'invalid', key: 'errors.deletion.wrongNumber' });
    }

    expect(await storedRequest(doomed.id)).toBeDefined();
    expect(await storedRequest(other.id)).toBeDefined();
  });

  it('asks for a confirmation with the second step from the last 15 minutes', async () => {
    const company = await createCompany(db);
    const { id } = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, id);
    const doomed = await storeRequest(company.id);
    const input = { request: doomed.id, confirmNumber: String(doomed.number) };

    await expect(
      deleteRequest(ctx, await actorFor(db, id, { confirmedAt: minutesAgo(16) }), input),
    ).rejects.toMatchObject({
      code: 'confirmation_required',
      key: 'errors.deletion.confirmationRequired',
    });
    expect(await storedRequest(doomed.id)).toBeDefined();

    await deleteRequest(ctx, await actorFor(db, id, { confirmedAt: minutesAgo(1) }), input);
    expect(await storedRequest(doomed.id)).toBeUndefined();
  });

  it('refuses past the limit of what one person deletes in an hour', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);
    await fillRateLimitBucket(db, `deletion:user:${admin.id}`, RATE_LIMITS.deletionsPerUser.limit);

    await expect(
      deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await storedRequest(doomed.id)).toBeDefined();
  });

  it('refuses an Admin who stopped being one while it was under way', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);

    const { second } = await atTheSameMoment(
      db,
      (tx) => tx.execute(sql`update "user" set platform_role = 'manager' where id = ${admin.id}`),
      () => deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) }),
    );

    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
    expect(await storedRequest(doomed.id)).toBeDefined();
  });

  it('makes a reply, logged time or a merge that waited for it find nothing', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const kept = await storeRequest(company.id);

    const changes: ((doomed: RequestRow) => Promise<unknown>)[] = [
      ({ id }) => replyToRequest(ctx, support, { request: id, body: 'On it.' }),
      ({ id }) => logTestTime(support, id),
      ({ id }) => mergeRequest(ctx, support, { request: id, into: String(kept.number) }),
      ({ number }) => mergeRequest(ctx, support, { request: kept.id, into: String(number) }),
    ];
    for (const change of changes) {
      // eslint-disable-next-line no-await-in-loop -- one pair after the other
      const doomed = await storeRequest(company.id);
      // eslint-disable-next-line no-await-in-loop -- one pair after the other
      const { second } = await atTheSameMoment(
        db,
        async (tx) => {
          await tx.delete(request).where(eq(request.id, doomed.id));
        },
        () => change(doomed),
      );
      expect(second).toMatchObject({ status: 'rejected', reason: { code: 'not_found' } });
    }
    expect((await storedRequest(kept.id))?.status).toBe('open');
  });

  it('waits for a change that’s under way, and settles the time and file it stored', async () => {
    await timeOn();
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);
    const time = await logTestTime(admin, doomed.id);

    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await tx
          .select({ id: request.id })
          .from(request)
          .where(eq(request.id, doomed.id))
          .for('no key update');
        await tx.insert(requestTime).values({
          requestId: doomed.id,
          userId: admin.id,
          workedOn: '2026-11-30',
          minutes: 45,
          rounding: 1,
          roundedMinutes: 45,
          counts: true,
          description: SECRET,
        });
        await tx.insert(requestAttachment).values({
          requestId: doomed.id,
          name: `${SECRET}.txt`,
          contentType: 'text/plain',
          size: 1,
          uploadedAt: new Date(),
        });
      },
      () => deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) }),
    );

    expect(second.status).toBe('fulfilled');
    expect(await tablesWith(SECRET)).toEqual([]);
    // Time stored a moment before still counts, and the file is noted, so neither is lost.
    expect(await db.$count(requestTime, eq(requestTime.companyId, company.id))).toBe(2);
    expect(await db.$count(deletedFile)).toBe(1);
    // Its time has no request to be corrected or removed on any more.
    await expect(
      removeTime(ctx, admin, { request: doomed.id, time: time.id, version: 1 }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('never gives its number to another request', async () => {
    const company = await createCompany(db);
    const admin = await staffActor(db, 'platform_admin');
    const doomed = await storeRequest(company.id);
    await deleteRequest(ctx, admin, { request: doomed.id, confirmNumber: String(doomed.number) });
    const next = await storeRequest(company.id);
    expect(next.number).toBeGreaterThan(doomed.number);
  });
});
