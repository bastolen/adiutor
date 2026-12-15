/**
 * @file Integration tests for managing SLAs: adding one with its name
 * (unique in any capitals) and its times per request type, editing both in
 * one save, archiving and restoring it, the times an archived SLA keeps,
 * archived types, and the audit log. Which roles may manage SLAs is in the
 * authorization matrix.
 */
import { inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { requestType } from '@/db/schema';
import { SLA_TIMES_MAX_TYPES } from '@/lib/input-rules';

import { auditEvents, setupTestContext, staffActor } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import {
  addSla,
  archiveSla,
  listSlas,
  restoreSla,
  type SlaTimesInput,
  type SlaView,
  slasInUse,
  updateSla,
} from './manage';

const { ctx, db } = setupTestContext();

/**
 * The dialog's fields for one type.
 *
 * @param type - The type's key.
 * @param fields - The fields that aren't empty.
 * @returns The fields.
 */
function times(type: string, fields: Partial<Omit<SlaTimesInput, 'type'>> = {}): SlaTimesInput {
  return {
    type,
    counting: 'all_days',
    responseHours: '',
    responseMinutes: '',
    resolutionHours: '',
    resolutionMinutes: '',
    ...fields,
  };
}

/**
 * An SLA as the list gives it.
 *
 * @param actor - A staff Admin.
 * @param id - The SLA's ID.
 * @returns The SLA.
 */
async function slaOf(actor: Actor, id: string): Promise<SlaView | undefined> {
  return (await listSlas(ctx, actor)).find((sla) => sla.id === id);
}

/**
 * The audit events' actions and details, oldest first.
 *
 * @returns Each event.
 */
async function events() {
  return auditEvents(db, { fields: ['action', 'details'] });
}

describe('adding an SLA', () => {
  it('adds it with its name and times in minutes, and records both', async () => {
    const admin = await staffActor(db, 'platform_admin');

    const { id } = await addSla(ctx, admin, {
      name: ' Standard ',
      times: [
        times('hotfix', { responseMinutes: '30', resolutionHours: '4' }),
        times('bug', {
          counting: 'business_hours',
          responseHours: '4',
          resolutionHours: '40',
          resolutionMinutes: '30',
        }),
        times('support', { counting: 'working_days', resolutionHours: '48' }),
        times('new_feature'),
      ],
    });

    const added = await slaOf(admin, id);
    expect(added).toMatchObject({ id, name: 'Standard', archived: false });
    expect(added?.targets).toHaveLength(3);
    expect(added?.targets).toEqual(
      expect.arrayContaining([
        { type: 'hotfix', counting: 'all_days', responseMinutes: 30, resolutionMinutes: 240 },
        { type: 'bug', counting: 'business_hours', responseMinutes: 240, resolutionMinutes: 2430 },
        {
          type: 'support',
          counting: 'working_days',
          responseMinutes: null,
          resolutionMinutes: 2880,
        },
      ]),
    );
    expect(await events()).toEqual([
      {
        action: 'sla_added',
        details: {
          sla: id,
          name: 'Standard',
          times: {
            hotfix: { counting: 'all_days', responseMinutes: 30, resolutionMinutes: 240 },
            bug: { counting: 'business_hours', responseMinutes: 240, resolutionMinutes: 2430 },
            support: { counting: 'working_days', responseMinutes: null, resolutionMinutes: 2880 },
          },
        },
      },
    ]);
  });

  it('refuses a name another SLA has, in any capitals, adding nothing', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await addSla(ctx, admin, { name: 'Standard', times: [] });

    await expect(
      addSla(ctx, admin, { name: 'STANDARD', times: [times('bug', { responseHours: '1' })] }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.slas.nameTaken' });
    expect(await listSlas(ctx, admin)).toHaveLength(1);
  });

  it('refuses a name that is not one, and a time that is not one, adding nothing', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(addSla(ctx, admin, { name: ' ', times: [] })).rejects.toThrow(ZodError);
    await expect(
      addSla(ctx, admin, { name: 'Gold', times: [times('bug', { responseHours: '1000' })] }),
    ).rejects.toMatchObject({ key: 'errors.slas.time' });
    expect(await listSlas(ctx, admin)).toEqual([]);
  });
});

describe('whether there are SLAs', () => {
  it('is false until the first is added, and stays true once it is archived', async () => {
    const admin = await staffActor(db, 'platform_admin');
    expect(await slasInUse(db)).toBe(false);
    const { id } = await addSla(ctx, admin, { name: 'Standard', times: [] });
    expect(await slasInUse(db)).toBe(true);
    await archiveSla(ctx, admin, { sla: id });
    expect(await slasInUse(db)).toBe(true);
  });
});

describe('the list of SLAs', () => {
  it('lists the ones that can be given first, each group by name, each with its times', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id: priority } = await addSla(ctx, admin, {
      name: 'priority',
      times: [times('hotfix', { responseHours: '1' })],
    });
    const { id: basic } = await addSla(ctx, admin, { name: 'Basic', times: [] });
    const { id: old } = await addSla(ctx, admin, { name: 'Archived one', times: [] });
    await archiveSla(ctx, admin, { sla: old });

    expect(await listSlas(ctx, admin)).toEqual([
      { id: basic, name: 'Basic', archived: false, targets: [], companies: 0 },
      {
        id: priority,
        name: 'priority',
        archived: false,
        targets: [
          { type: 'hotfix', counting: 'all_days', responseMinutes: 60, resolutionMinutes: null },
        ],
        companies: 0,
      },
      { id: old, name: 'Archived one', archived: true, targets: [], companies: 0 },
    ]);
  });
});

describe('editing an SLA', () => {
  it('changes its name and only the times the dialog changed, recording just that', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, {
      name: 'Standard',
      times: [times('hotfix', { responseHours: '1' }), times('bug', { resolutionHours: '8' })],
    });

    // The same again changes nothing and records nothing.
    expect(
      await updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('hotfix', { responseHours: '1' }), times('bug', { resolutionHours: '8' })],
      }),
    ).toEqual({ changed: false, name: 'Standard' });
    expect(
      await updateSla(ctx, admin, {
        sla: id,
        name: 'Basic',
        // Hotfix loses its times; Bug isn't sent, so it keeps them.
        times: [
          times('hotfix'),
          times('support', { counting: 'working_days', responseHours: '2' }),
        ],
      }),
    ).toEqual({ changed: true, name: 'Basic' });

    expect((await slaOf(admin, id))?.targets).toEqual(
      expect.arrayContaining([
        { type: 'bug', counting: 'all_days', responseMinutes: null, resolutionMinutes: 480 },
        {
          type: 'support',
          counting: 'working_days',
          responseMinutes: 120,
          resolutionMinutes: null,
        },
      ]),
    );
    expect((await events()).at(-1)).toEqual({
      action: 'sla_changed',
      details: {
        sla: id,
        name: 'Basic',
        from: {
          name: 'Standard',
          times: {
            hotfix: { counting: 'all_days', responseMinutes: 60, resolutionMinutes: null },
            support: null,
          },
        },
        to: {
          name: 'Basic',
          times: {
            hotfix: null,
            support: { counting: 'working_days', responseMinutes: 120, resolutionMinutes: null },
          },
        },
      },
    });
  });

  it('refuses another SLA’s name and an SLA that is not there', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, { name: 'Standard', times: [] });
    await addSla(ctx, admin, { name: 'Priority', times: [] });

    await expect(
      updateSla(ctx, admin, { sla: id, name: 'priority', times: [] }),
    ).rejects.toMatchObject({ key: 'errors.slas.nameTaken' });
    await expect(
      updateSla(ctx, admin, { sla: 'nope', name: 'Gold', times: [] }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it.each([
    ['hours past 999', { responseHours: '1000' }, 'response'],
    ['minutes past 59', { resolutionMinutes: '60' }, 'resolution'],
    ['no time at all', { responseHours: '0', responseMinutes: '0' }, 'response'],
    ['what is not a number', { resolutionHours: '2.5' }, 'resolution'],
    ['a negative number', { responseMinutes: '-5' }, 'response'],
  ])('refuses %s, naming the type and the time', async (_case, fields, time) => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, { name: 'Standard', times: [] });

    await expect(
      updateSla(ctx, admin, { sla: id, name: 'Standard', times: [times('bug', fields)] }),
    ).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.slas.time',
      values: { type: 'Bug', time },
    });
  });

  it('refuses a type that is not there, a counting that is not one, and too many types', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, { name: 'Standard', times: [] });

    await expect(
      updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('printers', { responseHours: '1' })],
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('bug', { counting: 'weekdays', responseHours: '1' })],
      }),
    ).rejects.toThrow(ZodError);
    await expect(
      updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: Array.from({ length: SLA_TIMES_MAX_TYPES + 1 }, (_, index) =>
          times(`type_${index}`),
        ),
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'validation.checkInput' });
  });

  it('lets an archived type keep or lose its times, but gives it none it hasn’t', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, {
      name: 'Standard',
      times: [times('bug', { responseHours: '1' })],
    });
    await db
      .update(requestType)
      .set({ archivedAt: new Date() })
      .where(inArray(requestType.key, ['bug', 'support']));

    await expect(
      updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('support', { responseHours: '1' })],
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.requestTypes.unavailable' });
    expect(
      await updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('bug', { responseHours: '2' })],
      }),
    ).toMatchObject({ changed: true });
    expect(
      await updateSla(ctx, admin, { sla: id, name: 'Standard', times: [times('bug')] }),
    ).toMatchObject({ changed: true });
  });

  it('renames an archived SLA but refuses to change its times until it is restored', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, {
      name: 'Standard',
      times: [times('bug', { responseHours: '1' })],
    });
    await archiveSla(ctx, admin, { sla: id });

    await expect(
      updateSla(ctx, admin, {
        sla: id,
        name: 'Standard',
        times: [times('bug', { responseHours: '2' })],
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.slas.archived' });
    // Its dialog sends no times while it's archived.
    expect(await updateSla(ctx, admin, { sla: id, name: 'Standard (old)', times: [] })).toEqual({
      changed: true,
      name: 'Standard (old)',
    });
    expect((await slaOf(admin, id))?.targets).toEqual([
      { type: 'bug', counting: 'all_days', responseMinutes: 60, resolutionMinutes: null },
    ]);

    await restoreSla(ctx, admin, { sla: id });
    expect(
      await updateSla(ctx, admin, {
        sla: id,
        name: 'Standard (old)',
        times: [times('bug', { responseHours: '2' })],
      }),
    ).toMatchObject({ changed: true });
  });
});

describe('archiving and restoring an SLA', () => {
  it('archives and restores it once each, recording each', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSla(ctx, admin, { name: 'Standard', times: [] });

    expect(await archiveSla(ctx, admin, { sla: id })).toEqual({ changed: true, name: 'Standard' });
    expect(await archiveSla(ctx, admin, { sla: id })).toEqual({ changed: false, name: 'Standard' });
    expect((await slaOf(admin, id))?.archived).toBe(true);
    expect(await restoreSla(ctx, admin, { sla: id })).toEqual({ changed: true, name: 'Standard' });
    expect(await restoreSla(ctx, admin, { sla: id })).toEqual({ changed: false, name: 'Standard' });

    expect((await events()).map(({ action }) => action)).toEqual([
      'sla_added',
      'sla_archived',
      'sla_restored',
    ]);
  });

  it('says an SLA that is not there is not found', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      archiveSla(ctx, admin, { sla: '019abcde-0000-7000-8000-000000000001' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
