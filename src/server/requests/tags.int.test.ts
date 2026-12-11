/**
 * @file Integration tests for tags (decision 0073): staff Admins adding,
 * editing, archiving and restoring them, and the list the staff read. Which
 * roles may do what is in the authorization matrix.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { auditEvents, staffActor, storeTag } from '../../../tests/integration/helpers';
import { addTag, archiveTag, listTags, restoreTag, updateTag } from './tags';
import { ctx, db } from './test-helpers';

/**
 * The audit events' actions and details, oldest first.
 *
 * @returns Each event.
 */
async function events() {
  return auditEvents(db, { fields: ['action', 'details'] });
}

describe('listing tags', () => {
  it('sorts them by name, ignoring case, with the archived ones last', async () => {
    const support = await staffActor(db, 'support');
    await storeTag(db, { key: 'urgent', name: 'urgent', tone: 'red' });
    await storeTag(db, { key: 'billing', name: 'Billing', archivedAt: new Date() });
    await storeTag(db, { key: 'onboarding', name: 'Onboarding', tone: 'green' });

    expect(await listTags(ctx, support)).toEqual([
      { key: 'onboarding', name: 'Onboarding', tone: 'green', archived: false },
      { key: 'urgent', name: 'urgent', tone: 'red', archived: false },
      { key: 'billing', name: 'Billing', tone: 'blue', archived: true },
    ]);
  });
});

describe('managing tags', () => {
  it('adds a tag with a key made from its name, and records it', async () => {
    const admin = await staffActor(db, 'platform_admin');

    const added = await addTag(ctx, admin, { name: ' Urgent fix ', tone: 'red' });

    expect(added).toEqual({ key: 'urgent_fix' });
    expect(await listTags(ctx, admin)).toEqual([
      { key: 'urgent_fix', name: 'Urgent fix', tone: 'red', archived: false },
    ]);
    expect(await events()).toEqual([
      { action: 'tag_added', details: { tag: 'urgent_fix', name: 'Urgent fix', tone: 'red' } },
    ]);
  });

  it('gives a new tag a key no tag has had, archived ones too', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeTag(db, { key: 'billing', name: 'Old billing', archivedAt: new Date() });

    expect(await addTag(ctx, admin, { name: 'Billing', tone: 'grey' })).toEqual({
      key: 'billing_2',
    });
  });

  it('adds two tags whose names make one key side by side, each with its own key', async () => {
    const admin = await staffActor(db, 'platform_admin');

    const added = await Promise.all([
      addTag(ctx, admin, { name: 'Billing', tone: 'blue' }),
      addTag(ctx, admin, { name: 'billing!', tone: 'red' }),
    ]);

    expect(added.map(({ key }) => key).sort()).toEqual(['billing', 'billing_2']);
  });

  it('refuses a name another tag has, in any capitals', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeTag(db, { key: 'billing', name: 'Billing' });
    const { key } = await addTag(ctx, admin, { name: 'Onboarding', tone: 'green' });

    await expect(addTag(ctx, admin, { name: 'BILLING', tone: 'grey' })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.tags.nameTaken',
    });
    await expect(
      updateTag(ctx, admin, { tag: key, name: 'billing', tone: 'green' }),
    ).rejects.toMatchObject({ key: 'errors.tags.nameTaken' });
  });

  it('refuses a name or tone that isn’t valid', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(addTag(ctx, admin, { name: '  ', tone: 'grey' })).rejects.toBeInstanceOf(ZodError);
    await expect(addTag(ctx, admin, { name: 'Billing', tone: 'danger' })).rejects.toBeInstanceOf(
      ZodError,
    );
    expect(await listTags(ctx, admin)).toEqual([]);
  });

  it('changes a tag’s name and tone, keeping its key, and records what changed', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeTag(db);

    expect(
      await updateTag(ctx, admin, { tag: 'billing', name: 'Invoices', tone: 'purple' }),
    ).toEqual({ changed: true });
    // The same values again change nothing, and record nothing.
    expect(
      await updateTag(ctx, admin, { tag: 'billing', name: 'Invoices', tone: 'purple' }),
    ).toEqual({ changed: false });

    expect(await listTags(ctx, admin)).toEqual([
      { key: 'billing', name: 'Invoices', tone: 'purple', archived: false },
    ]);
    expect(await events()).toEqual([
      {
        action: 'tag_changed',
        details: {
          tag: 'billing',
          from: { name: 'Billing', tone: 'blue' },
          to: { name: 'Invoices', tone: 'purple' },
        },
      },
    ]);
  });

  it('lets a tag change only the capitals of its own name', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeTag(db);

    expect(await updateTag(ctx, admin, { tag: 'billing', name: 'BILLING', tone: 'blue' })).toEqual({
      changed: true,
    });
  });

  it('archives and restores a tag, once each, and records both', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeTag(db);

    expect(await archiveTag(ctx, admin, { tag: 'billing' })).toEqual({
      changed: true,
      name: 'Billing',
    });
    expect(await archiveTag(ctx, admin, { tag: 'billing' })).toEqual({
      changed: false,
      name: 'Billing',
    });
    expect((await listTags(ctx, admin))[0]).toMatchObject({ archived: true });
    expect(await restoreTag(ctx, admin, { tag: 'billing' })).toEqual({
      changed: true,
      name: 'Billing',
    });
    expect(await restoreTag(ctx, admin, { tag: 'billing' })).toMatchObject({ changed: false });

    expect(await events()).toEqual([
      { action: 'tag_archived', details: { tag: 'billing', name: 'Billing' } },
      { action: 'tag_restored', details: { tag: 'billing', name: 'Billing' } },
    ]);
  });

  it('finds no tag that doesn’t exist, or a key that isn’t one', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      updateTag(ctx, admin, { tag: 'nothing', name: 'Billing', tone: 'grey' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(archiveTag(ctx, admin, { tag: 'Not a key!' })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(restoreTag(ctx, admin, { tag: 'nothing' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
