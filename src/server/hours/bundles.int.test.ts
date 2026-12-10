/**
 * @file Integration tests for a company's bundles of reserved hours
 * (decision 0068): adding, changing and removing one, each leaving a version
 * and an audit event; the form's refusals, and one bundle too many; a
 * change from a stale version or
 * to a removed bundle refused; a bundle of another company not found; and
 * bundles of a deactivated company still kept, but none while logging time
 * is off. Which roles may do what is in the authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { hoursBundle, hoursBundleVersion } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { BUNDLES_MAX } from '@/lib/hours';

import {
  auditEvents,
  createCompany,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
} from '../../../tests/integration/helpers';
import { addBundle, type BundleInput, changeBundle, removeBundle } from './bundles';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'hours.enabled': true });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * The bundle form's fields: 10 hours from 1 December 2026, without a last
 * day, reference or note, with what differs.
 *
 * @param company - The company's ID.
 * @param input - What differs.
 * @returns The fields.
 */
const form = (company: string, input: Partial<BundleInput> = {}): BundleInput => ({
  company,
  hours: '10',
  minutes: '',
  startsOn: '2026-12-01',
  endsOn: '',
  reference: '',
  note: '',
  ...input,
});

/**
 * Reads a bundle as it's stored.
 *
 * @param id - Its ID.
 * @returns The row.
 */
const bundleRow = async (id: string) =>
  firstRow(await db.select().from(hoursBundle).where(eq(hoursBundle.id, id)), 'the bundle');

/**
 * Reads a bundle's versions, oldest first, without their IDs and times.
 *
 * @param id - The bundle's ID.
 * @returns The versions.
 */
const versionsOf = async (id: string) =>
  db
    .select({
      version: hoursBundleVersion.version,
      change: hoursBundleVersion.change,
      minutes: hoursBundleVersion.minutes,
      startsOn: hoursBundleVersion.startsOn,
      endsOn: hoursBundleVersion.endsOn,
      reference: hoursBundleVersion.reference,
      note: hoursBundleVersion.note,
      userId: hoursBundleVersion.userId,
    })
    .from(hoursBundleVersion)
    .where(eq(hoursBundleVersion.bundleId, id))
    .orderBy(asc(hoursBundleVersion.version));

describe('adding a bundle', () => {
  it('stores it with its first version and records it', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    const { id } = await addBundle(
      ctx,
      finance,
      form(company.slug, {
        hours: '10',
        minutes: '30',
        startsOn: '2026-11-01',
        endsOn: '2027-01-31',
        reference: '  INV-2026-11 ',
        note: 'Reserved for the move.',
      }),
    );

    const values = {
      minutes: 630,
      startsOn: '2026-11-01',
      endsOn: '2027-01-31',
      reference: 'INV-2026-11',
      note: 'Reserved for the move.',
    };
    expect(await bundleRow(id)).toMatchObject({
      ...values,
      companyId: company.id,
      version: 1,
      removedAt: null,
    });
    expect(await versionsOf(id)).toEqual([
      { ...values, version: 1, change: 'added', userId: finance.id },
    ]);
    expect(
      await auditEvents(db, { fields: ['action', 'actorUserId', 'companyId', 'details'] }),
    ).toEqual([
      {
        action: 'hours_bundle_added',
        actorUserId: finance.id,
        companyId: company.id,
        details: { bundle: id, to: values },
      },
    ]);
  });

  it('stores an empty last day, reference and note as none', async () => {
    const manager = await staffActor(db, 'manager');
    const company = await createCompany(db);

    const { id } = await addBundle(
      ctx,
      manager,
      form(company.id, { hours: '', minutes: '45', reference: ' ', note: '' }),
    );

    expect(await bundleRow(id)).toMatchObject({
      minutes: 45,
      endsOn: null,
      reference: null,
      note: null,
    });
  });

  it.each([
    ['no time', { hours: '', minutes: '' }],
    ['no time at all', { hours: '0', minutes: '0' }],
    ['too many hours', { hours: '10000' }],
    ['more than the most hours', { hours: '9999', minutes: '1' }],
    ['too many minutes', { minutes: '60' }],
    ['what is not a number', { hours: 'ten' }],
  ])('refuses %s', async (_case, input) => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    await expect(addBundle(ctx, finance, form(company.id, input))).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.hours.bundleTime',
    });
    expect(await db.$count(hoursBundle)).toBe(0);
  });

  it('takes the most hours a bundle may have', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    const { id } = await addBundle(ctx, finance, form(company.id, { hours: '9999' }));

    expect(await bundleRow(id)).toMatchObject({ minutes: 9999 * 60 });
  });

  it('refuses a bundle more than a company may have, while removed ones do not count', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    await db.insert(hoursBundle).values(
      Array.from({ length: BUNDLES_MAX }, () => ({
        companyId: company.id,
        minutes: 60,
        startsOn: '2026-11-01',
      })),
    );

    await expect(addBundle(ctx, finance, form(company.id))).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.hours.tooMany',
      values: { maximum: BUNDLES_MAX },
    });
    await db
      .update(hoursBundle)
      .set({ removedAt: new Date() })
      .where(eq(hoursBundle.companyId, company.id));
    await expect(addBundle(ctx, finance, form(company.id))).resolves.toEqual({
      id: expect.any(String),
    });
  });

  it('refuses a last day before the first', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    await expect(
      addBundle(ctx, finance, form(company.id, { startsOn: '2026-12-01', endsOn: '2026-11-30' })),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.hours.bundleEnds' });
    // A bundle of one day is fine.
    await expect(
      addBundle(ctx, finance, form(company.id, { startsOn: '2026-12-01', endsOn: '2026-12-01' })),
    ).resolves.toEqual({ id: expect.any(String) });
  });

  it.each([
    ['a day that does not exist', { startsOn: '2026-02-30' }],
    ['a day before 2000', { startsOn: '1999-12-31' }],
    ['a last day after 2099', { endsOn: '2100-01-01' }],
    ['what is not a day', { startsOn: 'tomorrow' }],
    ['a reference that is too long', { reference: 'x'.repeat(101) }],
    ['a note that is too long', { note: 'x'.repeat(301) }],
    ['a reference with a control character', { reference: 'INV\u0007' }],
  ])('refuses %s', async (_case, input) => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    await expect(addBundle(ctx, finance, form(company.id, input))).rejects.toBeInstanceOf(ZodError);
  });

  it('keeps the bundles of a deactivated company', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db, { deactivated: true });

    await expect(addBundle(ctx, finance, form(company.id))).resolves.toEqual({
      id: expect.any(String),
    });
  });

  it('refuses every change while logging time is off', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const company = await createCompany(db);
    const bundle = await storeBundle(db, company.id);
    await saveSettings(db, { 'hours.enabled': false });

    const off = { code: 'invalid', key: 'errors.time.off' };
    await expect(addBundle(ctx, admin, form(company.id))).rejects.toMatchObject(off);
    await expect(
      changeBundle(ctx, admin, { ...form(company.id), bundle, version: 1 }),
    ).rejects.toMatchObject(off);
    await expect(
      removeBundle(ctx, admin, { company: company.id, bundle, version: 1 }),
    ).rejects.toMatchObject(off);
  });
});

describe('changing a bundle', () => {
  it('changes it, keeps the version it replaced and records it', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, finance, form(company.id, { reference: 'INV-1' }));

    expect(
      await changeBundle(ctx, finance, {
        ...form(company.id, { hours: '12', endsOn: '2027-06-30', reference: 'INV-1' }),
        bundle: id,
        version: 1,
      }),
    ).toEqual({ changed: true });

    const before = {
      minutes: 600,
      startsOn: '2026-12-01',
      endsOn: null,
      reference: 'INV-1',
      note: null,
    };
    const after = { ...before, minutes: 720, endsOn: '2027-06-30' };
    expect(await bundleRow(id)).toMatchObject({ ...after, version: 2 });
    expect(await versionsOf(id)).toEqual([
      { ...before, version: 1, change: 'added', userId: finance.id },
      { ...after, version: 2, change: 'changed', userId: finance.id },
    ]);
    expect(
      await auditEvents(db, {
        action: 'hours_bundle_changed',
        fields: ['actorUserId', 'companyId', 'details'],
      }),
    ).toEqual([
      {
        actorUserId: finance.id,
        companyId: company.id,
        details: { bundle: id, from: before, to: after },
      },
    ]);
  });

  it('leaves nothing behind when nothing changed', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, finance, form(company.id));

    expect(
      await changeBundle(ctx, finance, { ...form(company.id), bundle: id, version: 1 }),
    ).toEqual({ changed: false });

    expect(await bundleRow(id)).toMatchObject({ version: 1 });
    expect(await versionsOf(id)).toHaveLength(1);
    expect(await auditEvents(db, { action: 'hours_bundle_changed' })).toEqual([]);
  });

  it('refuses a change from a version that is no longer current', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, finance, form(company.id));
    await changeBundle(ctx, finance, {
      ...form(company.id, { hours: '11' }),
      bundle: id,
      version: 1,
    });

    await expect(
      changeBundle(ctx, finance, { ...form(company.id, { hours: '12' }), bundle: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.hours.bundleChanged' });
    expect(await bundleRow(id)).toMatchObject({ minutes: 660, version: 2 });
  });

  it('refuses to change a removed bundle', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, finance, form(company.id));
    await removeBundle(ctx, finance, { company: company.id, bundle: id, version: 1 });

    await expect(
      changeBundle(ctx, finance, { ...form(company.id, { hours: '12' }), bundle: id, version: 2 }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.hours.bundleChanged' });
  });

  it('does not find a bundle of another company', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);
    const another = await createCompany(db, { name: 'Adiutor Tests B' });
    const theirs = await storeBundle(db, another.id);

    const notFound = { code: 'not_found' };
    await expect(
      changeBundle(ctx, finance, { ...form(company.id), bundle: theirs, version: 1 }),
    ).rejects.toMatchObject(notFound);
    await expect(
      removeBundle(ctx, finance, { company: company.id, bundle: theirs, version: 1 }),
    ).rejects.toMatchObject(notFound);
    await expect(
      removeBundle(ctx, finance, { company: company.id, bundle: 'not-an-id', version: 1 }),
    ).rejects.toMatchObject(notFound);
    expect(await bundleRow(theirs)).toMatchObject({ version: 1, removedAt: null });
  });
});

describe('removing a bundle', () => {
  it('marks it removed, keeps what it held and records it', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, admin, form(company.id, { note: 'Trial hours.' }));

    await removeBundle(ctx, admin, { company: company.id, bundle: id, version: 1 });

    const held = {
      minutes: 600,
      startsOn: '2026-12-01',
      endsOn: null,
      reference: null,
      note: 'Trial hours.',
    };
    expect(await bundleRow(id)).toMatchObject({
      ...held,
      version: 2,
      removedAt: expect.any(Date),
    });
    expect((await versionsOf(id)).at(-1)).toEqual({
      ...held,
      version: 2,
      change: 'removed',
      userId: admin.id,
    });
    expect(
      await auditEvents(db, { action: 'hours_bundle_removed', fields: ['companyId', 'details'] }),
    ).toEqual([{ companyId: company.id, details: { bundle: id, from: held } }]);
  });

  it('refuses to remove it twice', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const company = await createCompany(db);
    const { id } = await addBundle(ctx, admin, form(company.id));
    await removeBundle(ctx, admin, { company: company.id, bundle: id, version: 1 });

    await expect(
      removeBundle(ctx, admin, { company: company.id, bundle: id, version: 2 }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.hours.bundleChanged' });
  });
});
