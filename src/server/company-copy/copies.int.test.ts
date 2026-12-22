/**
 * @file Integration tests for asking for a copy of a company's data and the
 * list of them (decision 0102): the confirmation, one at a time and three a
 * day, the audit event, and the email to whoever asked. Which roles may is
 * in the authorization matrix.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { companyCopy, membership, user } from '@/db/schema';

import {
  actorFor,
  auditEvents,
  createCompany,
  enableTwoFactor,
  memberActor,
  minutesAgo,
  setUserLocale,
} from '../../../tests/integration/helpers';
import { listCompanyCopies, startCompanyCopy } from './copies';
import { giveUpCompanyCopy } from './make';
import {
  companyAdmin,
  ctx,
  db,
  latestCopy,
  madeCopy,
  runJobs,
  sent,
  staffAdmin,
} from './test-helpers';

describe('startCompanyCopy', () => {
  it('starts one, records it, and lists it with who asked', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    await startCompanyCopy(ctx, admin, { company: company.slug });
    await expect(listCompanyCopies(ctx, admin, { company: company.id })).resolves.toMatchObject([
      { state: 'making', askedBy: admin.name, endsAt: null },
    ]);
    expect(await auditEvents(db, { action: 'company_copy_made' })).toMatchObject([
      { actorUserId: admin.id, companyId: company.id },
    ]);
    // The staff Admins see it too.
    await expect(
      listCompanyCopies(ctx, await staffAdmin(), { company: company.id }),
    ).resolves.toHaveLength(1);
  });

  it('asks for a second step from the last 15 minutes', async () => {
    const company = await createCompany(db);
    const { id } = await memberActor(db, company.id, 'admin');
    await enableTwoFactor(db, id);
    const stale = await actorFor(db, id, { confirmedAt: minutesAgo(16) });
    await expect(startCompanyCopy(ctx, stale, { company: company.id })).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    expect(await latestCopy(company.id)).toBeUndefined();
  });

  it('makes one at a time, also when two ask at once', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    const staff = await staffAdmin();
    const results = await Promise.allSettled([
      startCompanyCopy(ctx, admin, { company: company.id }),
      startCompanyCopy(ctx, staff, { company: company.id }),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { code: 'conflict' },
    });
    // Another company's isn't held up.
    const other = await createCompany(db, { slug: 'adiutor-tests-other' });
    await startCompanyCopy(ctx, staff, { company: other.id });
  });

  it('makes three in 24 hours, for the whole company', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    for (let made = 0; made < 3; made += 1) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      await madeCopy(admin, company.id);
    }
    await expect(
      startCompanyCopy(ctx, await staffAdmin(), { company: company.id }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    await db.update(companyCopy).set({ createdAt: sql`now() - interval '25 hours'` });
    await startCompanyCopy(ctx, admin, { company: company.id });
  });

  it('doesn’t count the ones that failed', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    for (let failed = 0; failed < 3; failed += 1) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      await startCompanyCopy(ctx, admin, { company: company.id });
      const { id = '' } =
        // eslint-disable-next-line no-await-in-loop -- See above.
        (await latestCopy(company.id)) ?? {};
      // eslint-disable-next-line no-await-in-loop -- See above.
      await giveUpCompanyCopy(ctx, id);
    }
    await expect(startCompanyCopy(ctx, admin, { company: company.id })).resolves.toBeUndefined();
  });

  it('leaves what’s over out of the list, before the hourly job deletes it', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    await madeCopy(admin, company.id);
    await db.update(companyCopy).set({ endsAt: minutesAgo(1) });
    await expect(listCompanyCopies(ctx, admin, { company: company.id })).resolves.toEqual([]);
  });
});

describe('the email about a copy', () => {
  it('goes to whoever asked, in their language, with the page and never the file', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    await setUserLocale(db, admin.id, 'nl-NL');
    const copy = await madeCopy(admin, company.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: admin.email,
      subject: `De kopie van de gegevens van ${company.name} is klaar`,
    });
    expect(sent[0]?.text).toContain(`/companies/${company.slug}/data`);
    expect(sent[0]?.text).not.toContain(copy.id);
  });

  it('isn’t sent to someone who may no longer have it, or once the copy is gone', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    await startCompanyCopy(ctx, admin, { company: company.id });
    await db.update(membership).set({ role: 'client' }).where(eq(membership.userId, admin.id));
    await runJobs();
    expect(await latestCopy(company.id)).toMatchObject({ state: 'ready' });

    const second = await companyAdmin(company.id);
    await startCompanyCopy(ctx, second, { company: company.id });
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, second.id));
    await runJobs();

    const other = await createCompany(db, { slug: 'adiutor-tests-other' });
    await startCompanyCopy(ctx, await companyAdmin(other.id), { company: other.id });
    await db.delete(companyCopy).where(eq(companyCopy.companyId, other.id));
    await runJobs();
    expect(sent).toEqual([]);
  });
});
