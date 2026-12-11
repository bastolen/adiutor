/**
 * @file Integration tests for a request's custom fields (decision 0075):
 * the staff change every field and the company's people who take part
 * change the company's own while the request is open, each changed field
 * with a line in the history (`field`, or `staff_field` only the staff
 * read), values checked against their field (each problem naming it), a
 * field changed meanwhile refused unless the form left it as it was, a
 * request's page giving each reader only the fields they may see, and the
 * fields the raise form asks; each changed field is news for the webhooks
 * that chose fields. Which roles may change fields is in the authorization
 * matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import {
  queuedJob,
  requestEntry,
  requestField,
  requestFieldChoice,
  requestFieldOption,
  requestFieldValue,
} from '@/db/schema';
import { FIELD_LONG_TEXT_MAX_LENGTH, FIELD_SHORT_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { NOT_FILLED_CHOICE } from '@/lib/requests';

import {
  createCompany,
  memberActor,
  minutesAgo,
  staffActor,
  storeField,
  storeWebhook,
} from '../../../tests/integration/helpers';
import { getRequest } from './detail';
import changeRequestFields, { listRaiseFields } from './request-fields';
import { changesOf, ctx, db, storedRequest, storeRequest } from './test-helpers';

/**
 * Stores the fields most tests use: a short text the company fills in, a
 * choice of one the company fills in (Production, Staging and an archived
 * Legacy), and a long text only the staff fill in.
 *
 * @returns The stored fields.
 */
async function storeFields() {
  const order = await storeField(db);
  const environment = await storeField(
    db,
    { key: 'environment', name: 'Environment', kind: 'choice' },
    ['Production', 'Staging', 'Legacy'],
  );
  await db
    .update(requestFieldOption)
    .set({ archivedAt: new Date() })
    .where(eq(requestFieldOption.key, 'legacy'));
  const cause = await storeField(db, {
    key: 'root_cause',
    name: 'Root cause',
    kind: 'long_text',
    filledBy: 'staff',
    placement: 'card',
  });
  return { order, environment, cause };
}

describe('changeRequestFields', () => {
  it('queues news of every changed field for a webhook that chose fields, in the change', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeFields();
    const hook = await storeWebhook(db, { name: 'Fields', events: ['fields'] });
    await storeWebhook(db, { name: 'Replies', events: ['reply'] });
    const raised = await storeRequest(company.id);
    await db.delete(queuedJob);

    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: {
        order_number: { was: null, to: 'PO-1001' },
        root_cause: { was: null, to: 'The certificate ran out.' },
      },
    });

    const entries = await db
      .select({ id: requestEntry.id })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, raised.id));
    const jobs = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'request-update'));
    // IDs only: what's sent is read when it's sent.
    expect(jobs.map(({ payload }) => payload)).toEqual(
      expect.arrayContaining(
        entries.map(({ id }) =>
          expect.objectContaining({ webhookId: hook, event: 'fields', entryId: id }),
        ),
      ),
    );
    expect(jobs).toHaveLength(2);
  });

  it('lets the staff fill in every field, each with a line in the history, moving the last activity only for the company’s', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeFields();
    const at = minutesAgo(60);
    const raised = await storeRequest(company.id, { lastActivityAt: at });

    expect(
      await changeRequestFields(ctx, support, {
        request: raised.id,
        values: { root_cause: { was: null, to: 'The certificate ran out.' } },
      }),
    ).toEqual({ changed: 1 });
    expect((await storedRequest(raised.id))?.lastActivityAt).toEqual(at);

    expect(
      await changeRequestFields(ctx, support, {
        request: String(raised.number),
        values: {
          order_number: { was: '', to: ' PO-1001 ' },
          environment: { was: null, to: ['staging'] },
          root_cause: { was: 'The certificate ran out.', to: 'The certificate ran out.' },
        },
      }),
    ).toEqual({ changed: 2 });
    expect((await storedRequest(raised.id))?.lastActivityAt).not.toEqual(at);

    expect(await changesOf(raised.id)).toEqual([
      ['staff_field', null, 'The certificate ran out.', 'staff'],
      ['field', null, 'PO-1001', 'staff'],
      ['field', null, 'staging', 'staff'],
    ]);
  });

  it('stores each kind in its own form, and clears a field with nothing filled in', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeField(db, { key: 'estimate', name: 'Estimate', kind: 'number', filledBy: 'staff' });
    await storeField(db, { key: 'go_live', name: 'Go-live', kind: 'date' });
    await storeField(db, { key: 'urgent', name: 'Urgent', kind: 'yes_no' });
    await storeField(db, { key: 'apps', name: 'Apps', kind: 'choice', multiple: true }, [
      'Web',
      'Mobile',
      'Desktop',
    ]);
    const raised = await storeRequest(company.id);

    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: {
        estimate: { was: null, to: '007.50' },
        go_live: { was: null, to: '2026-12-24' },
        urgent: { was: null, to: 'false' },
        // Stored in the options' order, whatever order they're sent in.
        apps: { was: null, to: ['desktop', 'web'] },
      },
    });
    const values = await db
      .select({
        number: requestFieldValue.numberValue,
        date: requestFieldValue.dateValue,
        boolean: requestFieldValue.booleanValue,
      })
      .from(requestFieldValue)
      .where(eq(requestFieldValue.requestId, raised.id));
    expect(values).toEqual(
      expect.arrayContaining([
        { number: '7.5000', date: null, boolean: null },
        { number: null, date: '2026-12-24', boolean: null },
        { number: null, date: null, boolean: false },
      ]),
    );
    expect(await changesOf(raised.id)).toEqual([
      ['staff_field', null, '7.5', 'staff'],
      ['field', null, '2026-12-24', 'staff'],
      ['field', null, 'false', 'staff'],
      ['field', null, 'web,desktop', 'staff'],
    ]);

    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: {
        estimate: { was: '7.5', to: '' },
        apps: { was: 'web,desktop', to: [] },
        urgent: { was: 'false', to: 'true' },
      },
    });
    expect(
      await db
        .select({ id: requestFieldChoice.id })
        .from(requestFieldChoice)
        .where(eq(requestFieldChoice.requestId, raised.id)),
    ).toEqual([]);
    expect((await changesOf(raised.id)).slice(4)).toEqual([
      ['staff_field', '7.5', null, 'staff'],
      ['field', 'false', 'true', 'staff'],
      ['field', 'web,desktop', null, 'staff'],
    ]);
  });

  it('reads "Not filled in" as clearing only a choice, and stores a text of a dash as it is', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeFields();
    const raised = await storeRequest(company.id);
    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: { environment: { was: null, to: 'staging' } },
    });

    expect(
      await changeRequestFields(ctx, support, {
        request: raised.id,
        values: {
          order_number: { was: null, to: NOT_FILLED_CHOICE },
          environment: { was: 'staging', to: NOT_FILLED_CHOICE },
        },
      }),
    ).toEqual({ changed: 2 });
    expect((await changesOf(raised.id)).slice(1)).toEqual([
      ['field', null, '-', 'staff'],
      ['field', 'staging', null, 'staff'],
    ]);
  });

  it('lets someone at the company who takes part change its own fields while the request is open', async () => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    await storeFields();
    const raised = await storeRequest(company.id);

    await changeRequestFields(ctx, client, {
      request: raised.id,
      values: { order_number: { was: null, to: 'PO-2002' } },
    });
    expect(await changesOf(raised.id)).toEqual([['field', null, 'PO-2002', 'company']]);

    // A field only the staff fill in doesn't exist for them.
    await expect(
      changeRequestFields(ctx, client, {
        request: raised.id,
        values: { root_cause: { was: null, to: 'A guess.' } },
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    const closed = await storeRequest(company.id, { status: 'done' });
    await expect(
      changeRequestFields(ctx, client, {
        request: closed.id,
        values: { order_number: { was: null, to: 'PO-3003' } },
      }),
    ).rejects.toMatchObject({ code: 'invalid', message: 'errors.fields.closed' });
  });

  it('refuses a Watcher, who only reads', async () => {
    const company = await createCompany(db);
    const watcher = await memberActor(db, company.id, 'watcher');
    await storeFields();
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestFields(ctx, watcher, {
        request: raised.id,
        values: { order_number: { was: null, to: 'PO-2002' } },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses a field changed meanwhile, keeps a colleague’s change to a field left as it was, and does nothing when it already holds the value', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeFields();
    const raised = await storeRequest(company.id);
    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: { order_number: { was: null, to: 'PO-1001' } },
    });

    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: {
          environment: { was: null, to: 'production' },
          order_number: { was: null, to: 'PO-9009' },
        },
      }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: 'errors.fields.changed',
      values: { field: 'Order number' },
    });
    // Nothing of the refused change is saved.
    expect(await changesOf(raised.id)).toHaveLength(1);

    // A field the form sends as it started stays as a colleague left it, while the other saves.
    expect(
      await changeRequestFields(ctx, support, {
        request: raised.id,
        values: {
          environment: { was: null, to: 'production' },
          order_number: { was: null, to: null },
        },
      }),
    ).toEqual({ changed: 1 });
    expect((await changesOf(raised.id)).map(([, , to]) => to)).toEqual(['PO-1001', 'production']);

    expect(
      await changeRequestFields(ctx, support, {
        request: raised.id,
        values: { order_number: { was: null, to: 'PO-1001' } },
      }),
    ).toEqual({ changed: 0 });
  });

  it('checks a choice against its field’s options, keeping an archived one the request has', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const { environment } = await storeFields();
    await storeField(db, { key: 'region', name: 'Region', kind: 'choice' }, ['Europe']);
    const raised = await storeRequest(company.id);
    const legacy = await db
      .select({ id: requestFieldOption.id })
      .from(requestFieldOption)
      .where(eq(requestFieldOption.key, 'legacy'));

    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: { environment: { was: null, to: ['production', 'staging'] } },
      }),
    ).rejects.toMatchObject({ message: 'errors.fields.oneChoice' });
    for (const to of ['legacy', 'europe', 'nothing']) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another
      await expect(
        changeRequestFields(ctx, support, {
          request: raised.id,
          values: { environment: { was: null, to } },
        }),
      ).rejects.toMatchObject({ message: 'errors.fields.unavailable' });
    }

    // Chosen before it was archived, it stays while something else changes.
    await db.insert(requestFieldChoice).values({
      requestId: raised.id,
      fieldId: environment.id,
      optionId: legacy[0]?.id ?? '',
    });
    expect(
      await changeRequestFields(ctx, support, {
        request: raised.id,
        values: {
          environment: { was: 'legacy', to: 'legacy' },
          order_number: { was: null, to: 'PO-1' },
        },
      }),
    ).toEqual({ changed: 1 });
  });

  it('refuses a value that doesn’t fit its field, and a field that’s archived or doesn’t exist', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    await storeFields();
    await storeField(db, { key: 'estimate', name: 'Estimate', kind: 'number' });
    await storeField(db, { key: 'old', name: 'Old', archivedAt: new Date() });
    const raised = await storeRequest(company.id);

    // Each problem names its field.
    for (const [values, message] of [
      [{ estimate: { was: null, to: '1,5' } }, 'errors.fields.number'],
      [{ order_number: { was: null, to: ['PO-1'] } }, 'errors.fields.text'],
      [{ order_number: { was: null, to: 'PO\n1' } }, 'errors.fields.text'],
    ] as const) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another
      await expect(
        changeRequestFields(ctx, support, { request: raised.id, values }),
      ).rejects.toMatchObject({
        code: 'invalid',
        message,
        values: { field: 'estimate' in values ? 'Estimate' : 'Order number' },
      });
    }
    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: { order_number: { was: null, to: 'x'.repeat(FIELD_SHORT_TEXT_MAX_LENGTH + 1) } },
      }),
    ).rejects.toMatchObject({
      message: 'errors.fields.tooLong',
      values: { field: 'Order number', maximum: FIELD_SHORT_TEXT_MAX_LENGTH },
    });
    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: { root_cause: { was: null, to: 'x'.repeat(FIELD_LONG_TEXT_MAX_LENGTH * 2 + 1) } },
      }),
    ).rejects.toMatchObject({
      message: 'errors.fields.tooLong',
      values: { field: 'Root cause', maximum: FIELD_LONG_TEXT_MAX_LENGTH },
    });
    for (const key of ['old', 'missing']) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another
      await expect(
        changeRequestFields(ctx, support, {
          request: raised.id,
          values: { [key]: { was: null, to: 'x' } },
        }),
      ).rejects.toMatchObject({ code: 'not_found' });
    }
    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: { 'Not a key': { was: null, to: 'x' } },
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('refuses a change on a deactivated company’s request', async () => {
    const company = await createCompany(db, { deactivated: true });
    const support = await staffActor(db, 'support');
    await storeFields();
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestFields(ctx, support, {
        request: raised.id,
        values: { order_number: { was: null, to: 'PO-1' } },
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('a request’s fields on its page', () => {
  it('gives the staff every field in use with its value, and the company only its own', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const watcher = await memberActor(db, company.id, 'watcher');
    await storeFields();
    await storeField(db, { key: 'old', name: 'Old', archivedAt: new Date() });
    const raised = await storeRequest(company.id);
    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: {
        environment: { was: null, to: 'staging' },
        root_cause: { was: null, to: 'The certificate ran out.' },
      },
    });

    const staffSees = await getRequest(ctx, support, raised.id);
    expect(staffSees.fields.map(({ key }) => key)).toEqual([
      'order_number',
      'environment',
      'root_cause',
    ]);
    expect(staffSees.fields[1]).toMatchObject({
      value: { kind: 'choice', value: ['staging'] },
      written: 'staging',
      chosen: [{ key: 'staging', name: 'Staging', archived: false }],
      // What may be chosen: the options in use, an archived one only once it's chosen.
      options: [
        { key: 'production', name: 'Production', archived: false },
        { key: 'staging', name: 'Staging', archived: false },
      ],
      editable: true,
    });
    expect(staffSees.fields[2]).toMatchObject({
      filledBy: 'staff',
      placement: 'card',
      value: { kind: 'long_text', value: 'The certificate ran out.' },
    });
    expect(
      staffSees.entries.map(({ kind, from, to, field }) => [kind, from, to, field?.change]),
    ).toEqual([
      ['field', null, null, 'filled'],
      ['staff_field', null, null, 'filled'],
    ]);
    expect(staffSees.entries[0]?.field).toMatchObject({
      name: 'Environment',
      toChoices: ['Staging'],
    });
    // A long text is only said to be filled in: its text isn't sent.
    expect(staffSees.entries[1]?.field).toMatchObject({ kind: 'long_text', from: null, to: null });

    const clientSees = await getRequest(ctx, client, raised.id);
    expect(clientSees.fields.map(({ key, editable }) => [key, editable])).toEqual([
      ['order_number', true],
      ['environment', true],
    ]);
    expect(clientSees.entries.map(({ kind }) => kind)).toEqual(['field']);
    expect(JSON.stringify(clientSees)).not.toContain('certificate');
    expect(JSON.stringify(clientSees)).not.toContain('Root cause');

    const watcherSees = await getRequest(ctx, watcher, raised.id);
    expect(watcherSees.fields.map(({ editable, options }) => [editable, options])).toEqual([
      [false, []],
      [false, []],
    ]);
  });

  it('hides an archived field with its value kept, and names a field as it’s called now', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const { order } = await storeFields();
    const raised = await storeRequest(company.id);
    await changeRequestFields(ctx, support, {
      request: raised.id,
      values: { order_number: { was: null, to: 'PO-1' } },
    });

    await db
      .update(requestField)
      .set({ name: 'Purchase order', archivedAt: new Date() })
      .where(eq(requestField.id, order.id));
    const seen = await getRequest(ctx, support, raised.id);
    expect(seen.fields.map(({ key }) => key)).not.toContain('order_number');
    expect(seen.entries[0]?.field).toMatchObject({ name: 'Purchase order', to: 'PO-1' });
    expect(
      await db
        .select({ text: requestFieldValue.textValue })
        .from(requestFieldValue)
        .where(eq(requestFieldValue.requestId, raised.id)),
    ).toEqual([{ text: 'PO-1' }]);
  });
});

describe('listRaiseFields', () => {
  it('lists the active fields the company fills in, in order, each choice with its active options', async () => {
    await storeFields();
    await storeField(db, {
      key: 'old',
      name: 'Old',
      archivedAt: new Date(),
    });
    await storeField(db, { key: 'po', name: 'PO', required: true });

    expect(await listRaiseFields(ctx)).toEqual([
      {
        key: 'order_number',
        name: 'Order number',
        description: '',
        kind: 'short_text',
        multiple: false,
        required: false,
        options: [],
      },
      {
        key: 'environment',
        name: 'Environment',
        description: '',
        kind: 'choice',
        multiple: false,
        required: false,
        // Legacy is archived: it stays on the requests that have it, and isn't offered.
        options: [
          { key: 'production', name: 'Production', archived: false },
          { key: 'staging', name: 'Staging', archived: false },
        ],
      },
      {
        key: 'po',
        name: 'PO',
        description: '',
        kind: 'short_text',
        multiple: false,
        required: true,
        options: [],
      },
    ]);
  });
});
