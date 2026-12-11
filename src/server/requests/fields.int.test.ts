/**
 * @file Integration tests for custom fields (decision 0078): staff Admins
 * adding, editing, moving, archiving and restoring them with their options,
 * and the list every reader gets, without the staff's fields for a company.
 * Which roles may do what is in the authorization matrix.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { requestFieldOption } from '@/db/schema';
import { MAX_ACTIVE_FIELDS, MAX_FIELD_OPTIONS } from '@/lib/input-rules';

import {
  auditEvents,
  createCompany,
  memberActor,
  staffActor,
  storeField,
} from '../../../tests/integration/helpers';
import {
  addRequestField,
  archiveRequestField,
  listRequestFields,
  moveRequestField,
  restoreRequestField,
  updateRequestField,
} from './fields';
import { ctx, db } from './test-helpers';

/**
 * The audit events' actions and details, oldest first.
 *
 * @returns Each event.
 */
async function events() {
  return auditEvents(db, { fields: ['action', 'details'] });
}

/** A short text field the company fills in, as the form sends it. */
const ORDER_NUMBER = {
  name: 'Order number',
  description: 'The number on your order.',
  kind: 'short_text',
  filledBy: 'company',
  required: true,
  multiple: false,
  placement: 'details',
  options: [],
};

/** A choice field the company fills in, as the form sends it. */
const ENVIRONMENT = {
  name: 'Environment',
  description: '',
  kind: 'choice',
  filledBy: 'company',
  required: false,
  multiple: false,
  placement: 'details',
  options: [{ name: 'Production' }, { name: 'Staging' }],
};

describe('listing fields', () => {
  it('lists them in their order with their options, archived ones too', async () => {
    const support = await staffActor(db, 'support');
    await storeField(db, { key: 'root_cause', name: 'Root cause', filledBy: 'staff' });
    await storeField(
      db,
      { key: 'environment', name: 'Environment', kind: 'choice', archivedAt: new Date() },
      ['Production', 'Staging'],
    );

    expect(await listRequestFields(ctx, support)).toEqual([
      {
        key: 'root_cause',
        name: 'Root cause',
        description: '',
        kind: 'short_text',
        filledBy: 'staff',
        required: false,
        multiple: false,
        placement: 'details',
        archived: false,
        options: [],
      },
      {
        key: 'environment',
        name: 'Environment',
        description: '',
        kind: 'choice',
        filledBy: 'company',
        required: false,
        multiple: false,
        placement: 'details',
        archived: true,
        options: [
          { key: 'production', name: 'Production', archived: false },
          { key: 'staging', name: 'Staging', archived: false },
        ],
      },
    ]);
  });

  it('leaves out the fields the staff fill in for someone at a company', async () => {
    const { id: companyId } = await createCompany(db);
    const admin = await memberActor(db, companyId, 'admin');
    await storeField(db, { key: 'root_cause', name: 'Root cause', filledBy: 'staff' });
    await storeField(db);

    expect((await listRequestFields(ctx, admin)).map(({ key }) => key)).toEqual(['order_number']);
  });
});

describe('managing fields', () => {
  it('adds a field at the end, with a key made from its name, and records it', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { key: 'root_cause', name: 'Root cause', filledBy: 'staff' });

    expect(await addRequestField(ctx, admin, ORDER_NUMBER)).toEqual({ key: 'order_number' });

    const fields = await listRequestFields(ctx, admin);
    expect(fields.map(({ key }) => key)).toEqual(['root_cause', 'order_number']);
    expect(fields[1]).toMatchObject({
      name: 'Order number',
      description: 'The number on your order.',
      required: true,
    });
    expect(await events()).toEqual([
      {
        action: 'request_field_added',
        details: {
          field: 'order_number',
          name: 'Order number',
          description: 'The number on your order.',
          kind: 'short_text',
          filledBy: 'company',
          required: true,
          multiple: false,
          placement: 'details',
          options: [],
        },
      },
    ]);
  });

  it('adds a choice field with its options, each with a key made from its name', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await addRequestField(ctx, admin, {
      ...ENVIRONMENT,
      multiple: true,
      options: [{ name: 'Production' }, { name: 'Staging', archived: true }, { name: '🚀' }],
    });

    expect(await listRequestFields(ctx, admin)).toEqual([
      expect.objectContaining({
        key: 'environment',
        multiple: true,
        options: [
          { key: 'production', name: 'Production', archived: false },
          { key: 'staging', name: 'Staging', archived: true },
          { key: 'option', name: '🚀', archived: false },
        ],
      }),
    ]);
  });

  it('makes only a company field required, and only a choice take several', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await addRequestField(ctx, admin, {
      ...ORDER_NUMBER,
      name: 'Root cause',
      filledBy: 'staff',
      multiple: true,
      options: [{ name: 'Ignored' }],
    });

    expect(await listRequestFields(ctx, admin)).toEqual([
      expect.objectContaining({ required: false, multiple: false, options: [] }),
    ]);
  });

  it('gives a new field a key no field has had, archived ones too', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { name: 'Old order number', archivedAt: new Date() });

    expect(await addRequestField(ctx, admin, ORDER_NUMBER)).toEqual({ key: 'order_number_2' });
  });

  it('adds two fields whose names make one key side by side, each with its own key', async () => {
    const admin = await staffActor(db, 'platform_admin');

    const added = await Promise.all([
      addRequestField(ctx, admin, ORDER_NUMBER),
      addRequestField(ctx, admin, { ...ORDER_NUMBER, name: 'Order number!' }),
    ]);

    expect(added.map(({ key }) => key).sort()).toEqual(['order_number', 'order_number_2']);
  });

  it('refuses a name another field has, in any capitals', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db);
    await storeField(db, { key: 'version', name: 'Version' });

    await expect(
      addRequestField(ctx, admin, { ...ORDER_NUMBER, name: 'ORDER NUMBER' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.fields.nameTaken' });
    await expect(
      updateRequestField(ctx, admin, { ...ORDER_NUMBER, field: 'version', name: 'order number' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.fields.nameTaken' });
  });

  it('refuses a choice field without an active option, or with two of one name', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      addRequestField(ctx, admin, { ...ENVIRONMENT, options: [] }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.fields.noOptions' });
    await expect(
      addRequestField(ctx, admin, {
        ...ENVIRONMENT,
        options: [{ name: 'Staging', archived: true }],
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.fields.noOptions' });
    await expect(
      addRequestField(ctx, admin, {
        ...ENVIRONMENT,
        options: [{ name: 'Staging' }, { name: 'STAGING' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.fields.optionNameTaken' });
    expect(await listRequestFields(ctx, admin)).toEqual([]);
  });

  it(`offers at most ${MAX_FIELD_OPTIONS} options at a time`, async () => {
    const admin = await staffActor(db, 'platform_admin');
    const options = Array.from({ length: MAX_FIELD_OPTIONS + 1 }, (_, index) => ({
      name: `Option ${index + 1}`,
    }));

    await expect(addRequestField(ctx, admin, { ...ENVIRONMENT, options })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.fields.tooManyOptions',
    });
    await addRequestField(ctx, admin, {
      ...ENVIRONMENT,
      options: options.map((option, index) => ({ ...option, archived: index === 0 })),
    });
  });

  it(`keeps at most ${MAX_ACTIVE_FIELDS} fields active at a time`, async () => {
    const admin = await staffActor(db, 'platform_admin');
    for (let index = 0; index < MAX_ACTIVE_FIELDS; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- each field takes the next place
      await storeField(db, { key: `field_${index}`, name: `Field ${index}` });
    }
    await storeField(db, { key: 'old', name: 'Old', archivedAt: new Date() });

    await expect(addRequestField(ctx, admin, ORDER_NUMBER)).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.fields.tooMany',
    });
    await expect(restoreRequestField(ctx, admin, { field: 'old' })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.fields.tooMany',
    });
    await archiveRequestField(ctx, admin, { field: 'field_0' });
    expect(await addRequestField(ctx, admin, ORDER_NUMBER)).toEqual({ key: 'order_number' });
  });

  it('edits a field and keeps its key, kind and who fills it in, and records it', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { required: true });

    expect(
      await updateRequestField(ctx, admin, {
        field: 'order_number',
        name: 'Purchase order',
        description: 'From your system.',
        required: false,
        placement: 'card',
        options: [],
      }),
    ).toEqual({ changed: true });

    expect(await listRequestFields(ctx, admin)).toEqual([
      expect.objectContaining({
        key: 'order_number',
        name: 'Purchase order',
        description: 'From your system.',
        kind: 'short_text',
        filledBy: 'company',
        required: false,
        placement: 'card',
      }),
    ]);
    expect(await events()).toEqual([
      {
        action: 'request_field_changed',
        details: {
          field: 'order_number',
          from: { name: 'Order number', description: '', required: true, placement: 'details' },
          to: {
            name: 'Purchase order',
            description: 'From your system.',
            required: false,
            placement: 'card',
          },
        },
      },
    ]);
  });

  it('says nothing changed when the form sends the field as it is', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { kind: 'choice', key: 'environment', name: 'Environment' }, [
      'Production',
      'Staging',
    ]);

    expect(
      await updateRequestField(ctx, admin, {
        ...ENVIRONMENT,
        field: 'environment',
        options: [
          { key: 'production', name: 'Production' },
          { key: 'staging', name: 'Staging' },
        ],
      }),
    ).toEqual({ changed: false });
    expect(await events()).toEqual([]);
  });

  it('adds, renames, reorders, archives and restores options, keeping their keys', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id: fieldId } = await storeField(
      db,
      { kind: 'choice', key: 'environment', name: 'Environment' },
      ['Production', 'Staging', 'Test'],
    );
    await db
      .update(requestFieldOption)
      .set({ archivedAt: new Date() })
      .where(and(eq(requestFieldOption.fieldId, fieldId), eq(requestFieldOption.key, 'test')));

    await updateRequestField(ctx, admin, {
      ...ENVIRONMENT,
      field: 'environment',
      options: [
        { key: 'staging', name: 'Acceptance' },
        { name: 'Staging' },
        { key: 'test', name: 'Test' },
        { key: 'production', name: 'Production', archived: true },
      ],
    });

    expect((await listRequestFields(ctx, admin))[0]?.options).toEqual([
      { key: 'staging', name: 'Acceptance', archived: false },
      { key: 'staging_2', name: 'Staging', archived: false },
      { key: 'test', name: 'Test', archived: false },
      { key: 'production', name: 'Production', archived: true },
    ]);
  });

  it('swaps two options’ names and passes names along a chain in one save', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { kind: 'choice', key: 'environment', name: 'Environment' }, [
      'Production',
      'Staging',
      'Test',
    ]);

    await updateRequestField(ctx, admin, {
      ...ENVIRONMENT,
      field: 'environment',
      options: [
        { key: 'production', name: 'Staging' },
        { key: 'staging', name: 'production' },
        { key: 'test', name: 'Test' },
      ],
    });
    await updateRequestField(ctx, admin, {
      ...ENVIRONMENT,
      field: 'environment',
      options: [
        { key: 'production', name: 'Test' },
        { key: 'staging', name: 'Staging' },
        { key: 'test', name: 'Acceptance' },
        { name: 'Production' },
      ],
    });

    expect((await listRequestFields(ctx, admin))[0]?.options).toEqual([
      { key: 'production', name: 'Test', archived: false },
      { key: 'staging', name: 'Staging', archived: false },
      { key: 'test', name: 'Acceptance', archived: false },
      { key: 'production_2', name: 'Production', archived: false },
    ]);
  });

  it('keeps the options the form left out after the ones it sent', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { kind: 'choice', key: 'environment', name: 'Environment' }, [
      'Production',
      'Staging',
    ]);

    await updateRequestField(ctx, admin, {
      ...ENVIRONMENT,
      field: 'environment',
      options: [{ key: 'staging', name: 'Staging' }],
    });

    expect((await listRequestFields(ctx, admin))[0]?.options.map(({ key }) => key)).toEqual([
      'staging',
      'production',
    ]);
  });

  it('says an option the field doesn’t have isn’t found', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { kind: 'choice', key: 'environment', name: 'Environment' }, [
      'Production',
    ]);
    await storeField(db, { kind: 'choice', key: 'region', name: 'Region' }, ['Europe']);

    await expect(
      updateRequestField(ctx, admin, {
        ...ENVIRONMENT,
        field: 'environment',
        options: [{ key: 'europe', name: 'Europe' }],
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      updateRequestField(ctx, admin, {
        ...ENVIRONMENT,
        field: 'environment',
        options: [
          { key: 'production', name: 'Production' },
          { key: 'production', name: 'Live' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('moves a field up and down, and leaves the first and last where they are', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db, { key: 'a', name: 'A' });
    await storeField(db, { key: 'b', name: 'B' });
    await storeField(db, { key: 'c', name: 'C' });

    expect(await moveRequestField(ctx, admin, { field: 'c', direction: 'up' })).toEqual({
      moved: true,
    });
    expect(await moveRequestField(ctx, admin, { field: 'a', direction: 'up' })).toEqual({
      moved: false,
    });
    expect(await moveRequestField(ctx, admin, { field: 'b', direction: 'down' })).toEqual({
      moved: false,
    });
    expect((await listRequestFields(ctx, admin)).map(({ key }) => key)).toEqual(['a', 'c', 'b']);
    expect(await events()).toEqual([]);
  });

  it('archives a field and restores it, and records both', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await storeField(db);

    expect(await archiveRequestField(ctx, admin, { field: 'order_number' })).toEqual({
      changed: true,
      name: 'Order number',
    });
    expect(await archiveRequestField(ctx, admin, { field: 'order_number' })).toEqual({
      changed: false,
      name: 'Order number',
    });
    expect((await listRequestFields(ctx, admin))[0]?.archived).toBe(true);
    expect(await restoreRequestField(ctx, admin, { field: 'order_number' })).toEqual({
      changed: true,
      name: 'Order number',
    });
    expect((await listRequestFields(ctx, admin))[0]?.archived).toBe(false);
    expect(await events()).toEqual([
      {
        action: 'request_field_archived',
        details: { field: 'order_number', name: 'Order number' },
      },
      {
        action: 'request_field_restored',
        details: { field: 'order_number', name: 'Order number' },
      },
    ]);
  });

  it('says a field that doesn’t exist isn’t found', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(archiveRequestField(ctx, admin, { field: 'nothing' })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      moveRequestField(ctx, admin, { field: 'nothing', direction: 'up' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      updateRequestField(ctx, admin, { ...ORDER_NUMBER, field: 'Not a key!' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a field that isn’t valid', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(addRequestField(ctx, admin, { ...ORDER_NUMBER, name: ' ' })).rejects.toThrow(
      ZodError,
    );
    await expect(addRequestField(ctx, admin, { ...ORDER_NUMBER, kind: 'colour' })).rejects.toThrow(
      ZodError,
    );
    await expect(
      addRequestField(ctx, admin, { ...ORDER_NUMBER, filledBy: 'everyone' }),
    ).rejects.toThrow(ZodError);
    await expect(
      addRequestField(ctx, admin, { ...ORDER_NUMBER, placement: 'sidebar' }),
    ).rejects.toThrow(ZodError);
    await expect(
      addRequestField(ctx, admin, { ...ENVIRONMENT, options: [{ name: '' }] }),
    ).rejects.toThrow(ZodError);
  });
});
