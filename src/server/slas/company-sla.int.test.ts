/**
 * @file Integration tests for a company's SLA: giving a company an SLA,
 * another one or none (archived SLAs only kept, never given), the audit log,
 * what its tab shows to the staff and to the company's people, who gets the
 * tab (nobody while there is no SLA at all), how many companies each SLA has, and
 * the SLAs the staff's companies table shows. Which roles may do what is in
 * the authorization matrix.
 */
import { describe, expect, it } from 'vitest';

import {
  auditEvents,
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import { getCompanyAccess } from '../access';
import { addClosedDay } from './calendar';
import { companySlas, getCompanySla, setCompanySla, showsCompanySla } from './company-sla';
import { addSla, archiveSla, listSlas } from './manage';

const { ctx, db } = setupTestContext();

/**
 * A staff Admin, a Manager and an SLA with a time for Bug.
 *
 * @returns The actors and the SLA's ID.
 */
async function setUp() {
  const admin = await staffActor(db, 'platform_admin');
  const manager = await staffActor(db, 'manager');
  const { id } = await addSla(ctx, admin, {
    name: 'Standard',
    times: [
      {
        type: 'bug',
        counting: 'business_hours',
        responseHours: '4',
        responseMinutes: '',
        resolutionHours: '',
        resolutionMinutes: '',
      },
    ],
  });
  return { admin, manager, sla: id };
}

describe('giving a company an SLA', () => {
  it('gives, changes and takes it away, recording each change', async () => {
    const { admin, manager, sla } = await setUp();
    const { id: priority } = await addSla(ctx, admin, { name: 'Priority', times: [] });
    const company = await createCompany(db);

    expect(await setCompanySla(ctx, manager, { company: company.id, sla })).toEqual({
      changed: true,
      name: 'Standard',
    });
    expect(await setCompanySla(ctx, manager, { company: company.slug, sla })).toEqual({
      changed: false,
      name: 'Standard',
    });
    // The same SLA in capitals is no change either.
    expect(
      await setCompanySla(ctx, manager, { company: company.id, sla: sla.toUpperCase() }),
    ).toMatchObject({ changed: false });
    await setCompanySla(ctx, manager, { company: company.id, sla: priority });
    expect(await setCompanySla(ctx, manager, { company: company.id, sla: '' })).toEqual({
      changed: true,
      name: null,
    });

    const events = await auditEvents(db, {
      actionLike: 'company_sla%',
      fields: ['action', 'companyId', 'details'],
    });
    expect(events.map(({ details }) => details)).toEqual([
      { from: null, to: { sla, name: 'Standard' } },
      { from: { sla, name: 'Standard' }, to: { sla: priority, name: 'Priority' } },
      { from: { sla: priority, name: 'Priority' }, to: null },
    ]);
    expect(events.every(({ companyId }) => companyId === company.id)).toBe(true);
  });

  it('never gives an archived SLA, but a company that has one keeps it', async () => {
    const { admin, manager, sla } = await setUp();
    const keeps = await createCompany(db, { name: 'Adiutor Tests Keeps' });
    const other = await createCompany(db, { name: 'Adiutor Tests Other' });
    await setCompanySla(ctx, manager, { company: keeps.id, sla });
    await archiveSla(ctx, admin, { sla });

    await expect(setCompanySla(ctx, manager, { company: other.id, sla })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.slas.archivedChoice',
    });
    expect(await setCompanySla(ctx, manager, { company: keeps.id, sla })).toEqual({
      changed: false,
      name: 'Standard',
    });
    expect((await getCompanySla(ctx, manager, { company: keeps.id })).sla).toMatchObject({
      id: sla,
      archived: true,
    });
  });

  it('refuses an SLA that is not there', async () => {
    const { manager } = await setUp();
    const company = await createCompany(db);

    await expect(
      setCompanySla(ctx, manager, {
        company: company.id,
        sla: '019abcde-0000-7000-8000-000000000001',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('counts the companies that have each SLA', async () => {
    const { admin, manager, sla } = await setUp();
    await setCompanySla(ctx, manager, { company: (await createCompany(db)).id, sla });
    await setCompanySla(ctx, manager, {
      company: (await createCompany(db, { name: 'Adiutor Tests Two' })).id,
      sla,
    });

    expect((await listSlas(ctx, admin)).find(({ id }) => id === sla)?.companies).toBe(2);
  });
});

describe('a company’s SLA tab', () => {
  it('shows the staff a company without an SLA, with the choices for those who may change it', async () => {
    const { admin, manager } = await setUp();
    await addSla(ctx, admin, { name: 'Archived', times: [] }).then(({ id }) =>
      archiveSla(ctx, admin, { sla: id }),
    );
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');

    const seen = await getCompanySla(ctx, manager, { company: company.id });
    expect(seen.sla).toBeNull();
    expect(seen.choices?.map(({ name }) => name)).toEqual(['Standard']);
    expect(seen.businessHours).toEqual({
      opensAt: 540,
      closesAt: 1020,
      workingDays: [1, 2, 3, 4, 5],
    });
    expect((await getCompanySla(ctx, support, { company: company.id })).choices).toBeNull();
  });

  it('shows the company’s people their SLA, its times and the closed days to come, without choices', async () => {
    const { admin, manager, sla } = await setUp();
    const company = await createCompany(db);
    const watcher = await memberActor(db, company.id, 'watcher');
    await addClosedDay(ctx, admin, { day: '2000-01-01', name: 'Long gone' });
    await addClosedDay(ctx, admin, { day: '2099-12-25', name: 'Christmas Day' });

    await expect(getCompanySla(ctx, watcher, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await setCompanySla(ctx, manager, { company: company.id, sla });

    expect(await getCompanySla(ctx, watcher, { company: company.id })).toMatchObject({
      sla: {
        id: sla,
        name: 'Standard',
        archived: false,
        targets: [
          {
            type: 'bug',
            counting: 'business_hours',
            responseMinutes: 240,
            resolutionMinutes: null,
          },
        ],
      },
      closedDays: [{ day: '2099-12-25', name: 'Christmas Day' }],
      choices: null,
    });
  });

  it('is nobody’s while there is no SLA at all', async () => {
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const client = await memberActor(db, company.id, 'client');

    expect(await showsCompanySla(ctx, await getCompanyAccess(db, manager, company.id))).toBe(false);
    expect(await showsCompanySla(ctx, await getCompanyAccess(db, client, company.id))).toBe(false);
    await expect(getCompanySla(ctx, manager, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('is shown to the staff once there is an SLA, and to the company’s people once it has one', async () => {
    const { manager, sla } = await setUp();
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const finance = await staffActor(db, 'finance');

    expect(await showsCompanySla(ctx, await getCompanyAccess(db, finance, company.id))).toBe(true);
    expect(await showsCompanySla(ctx, await getCompanyAccess(db, client, company.id))).toBe(false);
    await setCompanySla(ctx, manager, { company: company.id, sla });
    expect(await showsCompanySla(ctx, await getCompanyAccess(db, client, company.id))).toBe(true);
  });
});

describe('the SLAs of the companies table', () => {
  it('names each company’s SLA, archived or not, and leaves out the rest', async () => {
    const { admin, manager, sla } = await setUp();
    const { id: old } = await addSla(ctx, admin, { name: 'Old', times: [] });
    const [standard, archived, none, unasked] = await Promise.all([
      createCompany(db),
      createCompany(db),
      createCompany(db),
      createCompany(db),
    ]);
    await setCompanySla(ctx, manager, { company: standard.id, sla });
    await setCompanySla(ctx, manager, { company: archived.id, sla: old });
    await setCompanySla(ctx, manager, { company: unasked.id, sla });
    await archiveSla(ctx, admin, { sla: old });

    const support = await staffActor(db, 'support');
    const slas = await companySlas(ctx, support, [standard.id, archived.id, none.id]);
    expect([...slas.entries()].sort(([a], [b]) => a.localeCompare(b))).toEqual(
      [
        [standard.id, { name: 'Standard', archived: false }],
        [archived.id, { name: 'Old', archived: true }],
      ].sort(([a], [b]) => String(a).localeCompare(String(b))),
    );
    expect(await companySlas(ctx, support, [])).toEqual(new Map());
  });

  it('is refused to someone at a company', async () => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'admin');
    await expect(companySlas(ctx, client, [company.id])).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
