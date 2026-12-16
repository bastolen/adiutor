/**
 * @file The values of a request's custom fields (decision 0078): reading
 * them for its page, the fields the raise form asks and the values a new
 * request starts with (checked before it's raised, stored in the raising
 * transaction without history), and changing them as request work. The staff who work
 * on requests change every field; someone at the company who takes part
 * changes the company's fields while the request is open (`mayEditField`).
 * A field the staff fill in, its value and its history only ever reach
 * readers with `requests:view-internal`. Every changed field is an entry in
 * the history: `field` for a company field, which everyone reads and which
 * moves the last activity, and `staff_field`, which only the staff read.
 * Changing fields emails nobody, like a change of type; the webhooks that
 * chose fields hear of every change (`tellWebhooks`).
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { type ZodError, z } from 'zod';

import type { Database, DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import {
  request,
  requestEntry,
  requestField,
  requestFieldChoice,
  requestFieldOption,
  requestFieldValue,
} from '@/db/schema';
import type { Permission } from '@/lib/authz/permissions';
import {
  FIELD_LONG_TEXT_MAX_LENGTH,
  FIELD_SHORT_TEXT_MAX_LENGTH,
  MAX_ACTIVE_FIELDS,
} from '@/lib/input-rules';
import {
  canonicalFieldValue,
  type FieldFiller,
  type FieldKind,
  type FieldPlacement,
  type FieldValue,
  fieldNumber,
  mayEditField,
  NOT_FILLED_CHOICE,
  requestSide,
  type RequestStatus,
} from '@/lib/requests';
import { fieldSchema, fieldValueSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import {
  assertChangeLimit,
  CHANGE_MOMENT,
  changeRequest,
  requestToChange,
  workingPermission,
} from './change';
import { tellWebhooks } from './tell-webhooks';

/** An option of a choice field, as a request's page names it. */
export interface FieldChoiceView {
  /** Its key. */
  key: string;
  /** Its name now. */
  name: string;
  /** Whether it's archived: it stays where it's chosen, and can't be chosen again. */
  archived: boolean;
}

/** A custom field on a request's page, with the request's value for it. */
export interface RequestFieldValueView {
  /** The field's key, which the Edit fields form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** Its hint; empty when there's none. */
  description: string;
  /** Its kind. */
  kind: FieldKind;
  /** Who fills it in; a `staff` field only ever reaches readers with `requests:view-internal`. */
  filledBy: FieldFiller;
  /** Whether a choice takes several. */
  multiple: boolean;
  /** Where it shows. */
  placement: FieldPlacement;
  /** The request's value for it, or `null` when it isn't filled in. */
  value: FieldValue | null;
  /** The value in its written form (`canonicalFieldValue`), which the Edit fields form sends back as what it started from. */
  written: string | null;
  /** For a choice, the options chosen, in their order; empty otherwise. */
  chosen: FieldChoiceView[];
  /**
   * For a choice the reader may edit, what they may choose: the active options and the archived
   * ones the request has, in their order; empty otherwise.
   */
  options: FieldChoiceView[];
  /** Whether the reader may change it (`mayEditField`). */
  editable: boolean;
}

/** A field as the services read it. */
interface FieldRow {
  id: string;
  key: string;
  name: string;
  description: string;
  kind: FieldKind;
  filledBy: FieldFiller;
  multiple: boolean;
  placement: FieldPlacement;
}

/** An option as the services read it. */
interface OptionRow {
  id: string;
  fieldId: string;
  key: string;
  name: string;
  position: number;
  archivedAt: Date | null;
}

/** What a request holds for one field: a value of one column, or the options chosen. */
interface StoredValue {
  text: string | null;
  number: string | null;
  date: string | null;
  boolean: boolean | null;
  /** The chosen options' IDs. */
  optionIds: string[];
}

/**
 * The value a request holds for a field, read from what's stored.
 *
 * @param field - The field.
 * @param stored - What's stored for it, if anything.
 * @param options - The field's options, in their order.
 * @returns The value, or `null` when it isn't filled in.
 */
function valueOf(
  field: Pick<FieldRow, 'kind'>,
  stored: StoredValue | undefined,
  options: readonly OptionRow[],
): FieldValue | null {
  if (!stored) {
    return null;
  }
  switch (field.kind) {
    case 'short_text':
    case 'long_text':
      return stored.text === null ? null : { kind: field.kind, value: stored.text };
    case 'number': {
      const written = stored.number === null ? null : fieldNumber(stored.number);
      return written === null ? null : { kind: 'number', value: written };
    }
    case 'date':
      return stored.date === null ? null : { kind: 'date', value: stored.date };
    case 'yes_no':
      return stored.boolean === null ? null : { kind: 'yes_no', value: stored.boolean };
    case 'choice': {
      const keys = options.filter(({ id }) => stored.optionIds.includes(id)).map(({ key }) => key);
      return keys.length === 0 ? null : { kind: 'choice', value: keys };
    }
    default:
      return null;
  }
}

/**
 * What some requests hold for their fields, by request and field. Its two
 * reads run one after the other, since a change's transaction runs one query
 * at a time.
 *
 * @param db - The database, or a change's transaction.
 * @param requestIds - The requests.
 * @returns What each request holds, by its ID and the field's.
 */
async function storedValues(
  db: DatabaseOrTransaction,
  requestIds: readonly string[],
): Promise<Map<string, Map<string, StoredValue>>> {
  const byRequest = new Map<string, Map<string, StoredValue>>();
  if (requestIds.length === 0) {
    return byRequest;
  }
  /**
   * What a request holds for a field so far, kept in the map.
   *
   * @param requestId - The request.
   * @param fieldId - The field.
   * @returns Its stored value.
   */
  const slot = (requestId: string, fieldId: string): StoredValue => {
    const fields = byRequest.get(requestId) ?? new Map<string, StoredValue>();
    byRequest.set(requestId, fields);
    const found = fields.get(fieldId) ?? {
      text: null,
      number: null,
      date: null,
      boolean: null,
      optionIds: [],
    };
    fields.set(fieldId, found);
    return found;
  };
  const values = await db
    .select({
      requestId: requestFieldValue.requestId,
      fieldId: requestFieldValue.fieldId,
      text: requestFieldValue.textValue,
      number: requestFieldValue.numberValue,
      date: requestFieldValue.dateValue,
      boolean: requestFieldValue.booleanValue,
    })
    .from(requestFieldValue)
    .where(inArray(requestFieldValue.requestId, [...requestIds]));
  const choices = await db
    .select({
      requestId: requestFieldChoice.requestId,
      fieldId: requestFieldChoice.fieldId,
      optionId: requestFieldChoice.optionId,
    })
    .from(requestFieldChoice)
    .where(inArray(requestFieldChoice.requestId, [...requestIds]));
  values.forEach(({ requestId, fieldId, ...value }) =>
    Object.assign(slot(requestId, fieldId), value),
  );
  choices.forEach(({ requestId, fieldId, optionId }) =>
    slot(requestId, fieldId).optionIds.push(optionId),
  );
  return byRequest;
}

/**
 * The active fields a reader sees, in their order: every one for readers
 * with `requests:view-internal`, the company's for everyone else.
 *
 * @param db - The database, or a change's transaction.
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The fields.
 */
async function seenFields(db: DatabaseOrTransaction, internal: boolean): Promise<FieldRow[]> {
  return db
    .select({
      id: requestField.id,
      key: requestField.key,
      name: requestField.name,
      description: requestField.description,
      kind: requestField.kind,
      filledBy: requestField.filledBy,
      multiple: requestField.multiple,
      placement: requestField.placement,
    })
    .from(requestField)
    .where(
      and(
        isNull(requestField.archivedAt),
        internal ? undefined : eq(requestField.filledBy, 'company'),
      ),
    )
    .orderBy(asc(requestField.position));
}

/**
 * The options of some choice fields, each field's in their order.
 *
 * @param db - The database, or a change's transaction.
 * @param fieldIds - The fields.
 * @returns Their options.
 */
async function optionsOf(
  db: DatabaseOrTransaction,
  fieldIds: readonly string[],
): Promise<OptionRow[]> {
  if (fieldIds.length === 0) {
    return [];
  }
  return db
    .select({
      id: requestFieldOption.id,
      fieldId: requestFieldOption.fieldId,
      key: requestFieldOption.key,
      name: requestFieldOption.name,
      position: requestFieldOption.position,
      archivedAt: requestFieldOption.archivedAt,
    })
    .from(requestFieldOption)
    .where(inArray(requestFieldOption.fieldId, [...fieldIds]))
    .orderBy(asc(requestFieldOption.fieldId), asc(requestFieldOption.position));
}

/**
 * A request's fields as its page shows them: every active field the reader
 * sees, in order, with the request's value (or none), the names of the
 * options chosen, and whether the reader may change it. A field the staff
 * fill in is left out for readers without `requests:view-internal`, so
 * neither it nor its value reaches them; an archived field hides, its value
 * kept.
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param requestId - The request.
 * @param reader - Who reads it.
 * @param reader.permissions - Their permissions in the request's company.
 * @param reader.internal - Whether they have `requests:view-internal`.
 * @param reader.readOnly - Whether nothing of the request may change (its company is
 *   deactivated), so no field is editable.
 * @param status - The request's status, for whether they may change a field.
 * @returns The fields.
 */
export async function requestFieldValues(
  db: Database,
  requestId: string,
  reader: { permissions: ReadonlySet<Permission>; internal: boolean; readOnly: boolean },
  status: RequestStatus,
): Promise<RequestFieldValueView[]> {
  const fields = await seenFields(db, reader.internal);
  if (fields.length === 0) {
    return [];
  }
  const [stored, options] = await Promise.all([
    storedValues(db, [requestId]),
    optionsOf(
      db,
      fields.filter(({ kind }) => kind === 'choice').map(({ id }) => id),
    ),
  ]);
  const held = stored.get(requestId);
  return fields.map(({ id, ...field }) => {
    const own = options.filter(({ fieldId }) => fieldId === id);
    const value = valueOf(field, held?.get(id), own);
    const chosenKeys = value?.kind === 'choice' ? value.value : [];
    const editable = !reader.readOnly && mayEditField(reader.permissions, status, field.filledBy);
    /**
     * An option as the page names it.
     *
     * @param option - The option.
     * @returns Its key, name and whether archived.
     */
    const view = (option: OptionRow): FieldChoiceView => ({
      key: option.key,
      name: option.name,
      archived: option.archivedAt !== null,
    });
    return {
      ...field,
      value,
      written: value === null ? null : canonicalFieldValue(value),
      chosen: own.filter(({ key }) => chosenKeys.includes(key)).map(view),
      options: editable
        ? own
            .filter(({ key, archivedAt }) => archivedAt === null || chosenKeys.includes(key))
            .map(view)
        : [],
      editable,
    };
  });
}

/** A request's field as webhooks are told it (decision 0078). */
export interface FieldForWebhooks {
  /** The field's key, which never changes. */
  key: string;
  /** Its kind. */
  kind: FieldKind;
  /** The request's value for it, or `null` when it isn't filled in. */
  value: FieldValue | null;
  /** For a choice, the names of the field's options as they are now, by key; empty otherwise. */
  optionNames: ReadonlyMap<string, string>;
}

/**
 * The names of some choice fields' options as they are now, archived ones
 * too: an option is never deleted, so every key a history entry holds has
 * one.
 *
 * @param db - The database.
 * @param fieldIds - The fields.
 * @returns Each field's option names by key, by the field's ID.
 */
export async function fieldOptionNames(
  db: DatabaseOrTransaction,
  fieldIds: readonly string[],
): Promise<Map<string, Map<string, string>>> {
  const byField = new Map<string, Map<string, string>>();
  (await optionsOf(db, fieldIds)).forEach(({ fieldId, key, name }) => {
    const names = byField.get(fieldId) ?? new Map<string, string>();
    names.set(key, name);
    byField.set(fieldId, names);
  });
  return byField;
}

/**
 * A request's fields as a webhook that chose them is told them: every
 * active field in order, the staff's own too (webhooks are the staff's,
 * decision 0046), with the request's value or none.
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param requestId - The request.
 * @returns The fields.
 */
export async function requestFieldsForWebhooks(
  db: Database,
  requestId: string,
): Promise<FieldForWebhooks[]> {
  const fields = await seenFields(db, true);
  if (fields.length === 0) {
    return [];
  }
  const choices = fields.filter(({ kind }) => kind === 'choice').map(({ id }) => id);
  const [stored, options] = await Promise.all([
    storedValues(db, [requestId]),
    optionsOf(db, choices),
  ]);
  const held = stored.get(requestId);
  return fields.map((field) => {
    const own = options.filter(({ fieldId }) => fieldId === field.id);
    return {
      key: field.key,
      kind: field.kind,
      value: valueOf(field, held?.get(field.id), own),
      optionNames: new Map(own.map(({ key, name }) => [key, name])),
    };
  });
}

/** What the Edit fields form sends for one field. */
export interface FieldValueChange {
  /**
   * The value the form started from, in its written form (`canonicalFieldValue`), or `null` (or
   * an empty text) when the field wasn't filled in.
   */
  was: string | null;
  /**
   * What was filled in: a text (a number with a point for decimals, a day as `YYYY-MM-DD`, `true`
   * or `false` for yes or no), or the keys of the options chosen. Empty, an empty list or `null`
   * clears the field, and so does `NOT_FILLED_CHOICE` for a choice field (only there).
   */
  to: string | readonly string[] | null;
}

/** The written form of what was filled in for one field, as it's checked and stored. */
type NewValue = { value: FieldValue; optionIds: string[] } | null;

/**
 * The error for a value that doesn't fit its field's kind or limits, naming
 * the field: the schemas' own messages don't, and a form shows one message
 * above all its fields.
 *
 * @param field - The field.
 * @param error - What the field's schema (`fieldValueSchema`) threw.
 * @returns The error, `invalid` with a message for the field's kind and the problem.
 */
function valueError(field: Pick<FieldRow, 'name' | 'kind'>, error: ZodError): ServiceError {
  const values = { field: field.name };
  switch (field.kind) {
    case 'number':
      return new ServiceError('invalid', 'errors.fields.number', values);
    case 'date':
      return new ServiceError('invalid', 'errors.fields.day', values);
    case 'yes_no':
      return new ServiceError('invalid', 'errors.fields.yesNo', values);
    default:
      return error.issues[0]?.message === 'validation.fieldText.tooLong'
        ? new ServiceError('invalid', 'errors.fields.tooLong', {
            ...values,
            maximum:
              field.kind === 'long_text' ? FIELD_LONG_TEXT_MAX_LENGTH : FIELD_SHORT_TEXT_MAX_LENGTH,
          })
        : new ServiceError('invalid', 'errors.fields.text', values);
  }
}

/**
 * Reads what was filled in for a field into its value, checked against the
 * field's kind and limits.
 *
 * @param field - The field.
 * @param options - Its options, in their order.
 * @param chosenBefore - The keys of the options the request has now (an archived one may stay).
 * @param to - What was filled in.
 * @returns The value with the options it chooses, or `null` when the field is cleared.
 * @throws {ServiceError} `invalid` when a choice names more than one option for a field of one
 *   (`errors.fields.oneChoice`) or an option it can't have (`errors.fields.unavailable`), and
 *   when a value doesn't fit the field's kind or limits (`valueError`).
 */
function newValue(
  field: FieldRow,
  options: readonly OptionRow[],
  chosenBefore: readonly string[],
  to: FieldValueChange['to'],
): NewValue {
  if (field.kind === 'choice') {
    // "Not filled in" of a one-choice select chooses nothing; for any other kind it's a text.
    const keys = [
      ...new Set(
        to === null ? [] : [to].flat().filter((key) => key !== '' && key !== NOT_FILLED_CHOICE),
      ),
    ];
    if (keys.length === 0) {
      return null;
    }
    if (keys.length > 1 && !field.multiple) {
      throw new ServiceError('invalid', 'errors.fields.oneChoice', { field: field.name });
    }
    const chosen = options.filter(
      ({ key, archivedAt }) =>
        keys.includes(key) && (archivedAt === null || chosenBefore.includes(key)),
    );
    if (chosen.length !== keys.length) {
      throw new ServiceError('invalid', 'errors.fields.unavailable', { field: field.name });
    }
    return {
      value: { kind: 'choice', value: chosen.map(({ key }) => key) },
      optionIds: chosen.map(({ id }) => id),
    };
  }
  // A list for a field of one value is refused by the schema, as anything but a text is.
  const parsed = fieldValueSchema(field.kind).safeParse(to ?? '');
  if (!parsed.success) {
    throw valueError(field, parsed.error);
  }
  const written = parsed.data;
  if (written === '') {
    return null;
  }
  switch (field.kind) {
    case 'number':
      return { value: { kind: 'number', value: written }, optionIds: [] };
    case 'date':
      return { value: { kind: 'date', value: written }, optionIds: [] };
    case 'yes_no':
      return { value: { kind: 'yes_no', value: written === 'true' }, optionIds: [] };
    default:
      return { value: { kind: field.kind, value: written }, optionIds: [] };
  }
}

/**
 * Stores a request's new value for a field in place of what it held: one
 * row of `request_field_value`, or a row of `request_field_choice` per
 * option chosen; nothing for a cleared field.
 *
 * @param tx - The change's transaction.
 * @param requestId - The request.
 * @param field - The field.
 * @param next - The new value with the options it chooses, or `null` to clear it.
 */
async function storeValue(
  tx: DatabaseTransaction,
  requestId: string,
  field: Pick<FieldRow, 'id' | 'kind'>,
  next: NewValue,
): Promise<void> {
  await tx
    .delete(requestFieldValue)
    .where(
      and(eq(requestFieldValue.requestId, requestId), eq(requestFieldValue.fieldId, field.id)),
    );
  await tx
    .delete(requestFieldChoice)
    .where(
      and(eq(requestFieldChoice.requestId, requestId), eq(requestFieldChoice.fieldId, field.id)),
    );
  if (next === null) {
    return;
  }
  if (next.value.kind === 'choice') {
    await tx
      .insert(requestFieldChoice)
      .values(next.optionIds.map((optionId) => ({ requestId, fieldId: field.id, optionId })));
    return;
  }
  const { value } = next;
  await tx.insert(requestFieldValue).values({
    requestId,
    fieldId: field.id,
    textValue: value.kind === 'short_text' || value.kind === 'long_text' ? value.value : null,
    numberValue: value.kind === 'number' ? value.value : null,
    dateValue: value.kind === 'date' ? value.value : null,
    booleanValue: value.kind === 'yes_no' ? value.value : null,
  });
}

/** The keys of the fields one change may name: at most as many as may be active. */
const changedKeysSchema = z.array(fieldSchema).max(MAX_ACTIVE_FIELDS);

/**
 * Changes a request's custom fields: the ones whose value differs from what
 * the request holds. The form sends each field it showed with the value it
 * started from (`was`). A field whose value is what was filled in already
 * is left alone, and so is one the form sends as it started (the editor
 * didn't touch it), even when a colleague changed it meanwhile: their value
 * stays. One the editor changed that a colleague changed meanwhile to
 * something else is refused (`errors.fields.changed`), so nothing is
 * overwritten unseen, and nothing is saved.
 *
 * Who may change a field comes from `mayEditField`: the staff who work on
 * requests change every field, someone at the company who takes part
 * changes the company's fields while the request is open. A field the
 * reader doesn't see (one the staff fill in, for a company reader), an
 * archived one or one that doesn't exist is "not found". A value must fit
 * its field's kind and limits; a choice must name options of that field
 * that aren't archived, though one the request has already stays.
 *
 * Every changed field gets an entry in the history with what it was and
 * what it became, in their written forms: `field` for a company field,
 * which moves the last activity, and `staff_field`, which only the staff
 * read. Nobody is emailed; each entry is news for the webhooks that chose
 * fields, queued in the change's transaction.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:contribute` in the request's company.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.values - What was filled in for each field, by its key.
 * @returns How many fields changed.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request or a field, `forbidden` when they may not
 *   change a field, `invalid` when the company is deactivated, a company reader's request is
 *   closed (`errors.fields.closed`), a choice doesn't fit (`errors.fields.oneChoice`,
 *   `errors.fields.unavailable`) or a value doesn't fit its field's kind or limits, naming the
 *   field (`errors.fields.number`, `day`, `yesNo`, `tooLong`, `text`),
 *   `rate_limited` past `RATE_LIMITS.requestChangesPerUser`, `conflict` when a field changed
 *   meanwhile (`errors.fields.changed`).
 * @throws {ZodError} When a key isn't one in form or there are too many.
 */
export default async function changeRequestFields(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; values: Readonly<Record<string, FieldValueChange>> },
): Promise<{ changed: number }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:contribute');
  const keys = changedKeysSchema.parse(Object.keys(input.values));
  const { permissions } = access;
  const internal = permissions.has('requests:view-internal');
  await assertChangeLimit(ctx, actor);
  if (keys.length === 0) {
    return { changed: 0 };
  }

  return changeRequest(ctx, actor, access, workingPermission(permissions), async (tx, locked) => {
    // Shared, so archiving a field or its options takes turns with filling it in.
    const fields = await tx
      .select({
        id: requestField.id,
        key: requestField.key,
        name: requestField.name,
        description: requestField.description,
        kind: requestField.kind,
        filledBy: requestField.filledBy,
        multiple: requestField.multiple,
        placement: requestField.placement,
        archivedAt: requestField.archivedAt,
      })
      .from(requestField)
      .where(inArray(requestField.key, keys))
      .orderBy(asc(requestField.position))
      .for('share');
    const named = fields.filter(
      ({ archivedAt, filledBy }) => archivedAt === null && (internal || filledBy === 'company'),
    );
    if (named.length !== keys.length) {
      throw notFoundError();
    }
    named.forEach(({ filledBy }) => {
      if (!mayEditField(permissions, locked.status, filledBy)) {
        throw filledBy === 'company' && permissions.has('requests:contribute')
          ? new ServiceError('invalid', 'errors.fields.closed')
          : new ServiceError('forbidden', 'errors.forbidden');
      }
    });
    const options = await tx
      .select({
        id: requestFieldOption.id,
        fieldId: requestFieldOption.fieldId,
        key: requestFieldOption.key,
        name: requestFieldOption.name,
        position: requestFieldOption.position,
        archivedAt: requestFieldOption.archivedAt,
      })
      .from(requestFieldOption)
      .where(
        inArray(
          requestFieldOption.fieldId,
          named.map(({ id }) => id),
        ),
      )
      .orderBy(asc(requestFieldOption.fieldId), asc(requestFieldOption.position))
      .for('share');
    const stored = await storedValues(tx, [locked.id]);
    const held = stored.get(locked.id);
    const changes = named.flatMap((field) => {
      const own = options.filter(({ fieldId }) => fieldId === field.id);
      const before = valueOf(field, held?.get(field.id), own);
      const from = before === null ? null : canonicalFieldValue(before);
      const change = input.values[field.key];
      const next = newValue(
        field,
        own,
        before?.kind === 'choice' ? before.value : [],
        change?.to ?? null,
      );
      const to = next === null ? null : canonicalFieldValue(next.value);
      if (to === from) {
        return [];
      }
      const was = change?.was ? change.was : null;
      // Left as the form showed it: whatever a colleague made of it meanwhile stays.
      if (to === was) {
        return [];
      }
      if (was !== from) {
        throw new ServiceError('conflict', 'errors.fields.changed', { field: field.name });
      }
      return [{ field, next, from, to }];
    });
    if (changes.length === 0) {
      return { changed: 0 };
    }

    for (const { field, next } of changes) {
      // eslint-disable-next-line no-await-in-loop -- one statement at a time on the transaction
      await storeValue(tx, locked.id, field, next);
    }
    const entries = await tx
      .insert(requestEntry)
      .values(
        changes.map(({ field, from, to }) => ({
          requestId: locked.id,
          kind: field.filledBy === 'staff' ? ('staff_field' as const) : ('field' as const),
          authorId: actor.id,
          authorSide: requestSide(permissions),
          ...signedInAsWork(actor),
          fieldId: field.id,
          fromValue: from,
          toValue: to,
          createdAt: CHANGE_MOMENT,
        })),
      )
      .returning({ id: requestEntry.id });
    // Webhooks that chose fields hear of every one changed, the staff's own too, whoever did it.
    await tellWebhooks(
      tx,
      { requestId: locked.id, typeKey: locked.type },
      entries.map(({ id }) => ({ event: 'fields' as const, entryId: id })),
    );
    // The company sees its own fields change, like a title; the staff's fields aren't activity.
    if (changes.some(({ field }) => field.filledBy === 'company')) {
      await tx
        .update(request)
        .set({ lastActivityAt: CHANGE_MOMENT })
        .where(eq(request.id, locked.id));
    }
    return { changed: changes.length };
  });
}

/** A custom field the raise form asks, with the options it offers. */
export interface RaiseFieldView {
  /** Its key, which names its input (`field.<key>`). */
  key: string;
  /** Its name. */
  name: string;
  /** Its hint; empty when there's none. */
  description: string;
  /** Its kind. */
  kind: FieldKind;
  /** Whether a choice takes several. */
  multiple: boolean;
  /** Whether it must be filled in on a company's request. */
  required: boolean;
  /** For a choice, the options that aren't archived, in their order; empty otherwise. */
  options: FieldChoiceView[];
}

/**
 * The custom fields the raise form asks (decision 0078): the active fields
 * the company fills in, in their order, each choice with its active
 * options. The staff's own fields are never asked there: the staff fill
 * them in on the request's page. Everyone who may raise a request reads
 * them, as the request's page shows the company's fields to its readers.
 *
 * @param ctx - Service context.
 * @returns The fields.
 */
export async function listRaiseFields(ctx: ServiceContext): Promise<RaiseFieldView[]> {
  const fields = await ctx.db
    .select({
      id: requestField.id,
      key: requestField.key,
      name: requestField.name,
      description: requestField.description,
      kind: requestField.kind,
      multiple: requestField.multiple,
      required: requestField.required,
    })
    .from(requestField)
    .where(and(isNull(requestField.archivedAt), eq(requestField.filledBy, 'company')))
    .orderBy(asc(requestField.position));
  const options = await optionsOf(
    ctx.db,
    fields.filter(({ kind }) => kind === 'choice').map(({ id }) => id),
  );
  return fields.map(({ id, ...field }) => ({
    ...field,
    options: options
      .filter(({ fieldId, archivedAt }) => fieldId === id && archivedAt === null)
      .map(({ key, name }) => ({ key, name, archived: false })),
  }));
}

/** The values a new request starts with, checked against their fields (`checkRaisedFieldValues`). */
export interface RaisedFieldValues {
  /** Each field filled in, with its value. */
  values: { field: Pick<FieldRow, 'id' | 'kind'>; next: NonNullable<NewValue> }[];
}

/**
 * Checks what the raise form filled in for the custom fields, before the
 * request is raised: each active company field's value against its kind,
 * limits and options, and, when asked, that every required one is filled
 * in (not on an internal request, which no company fills in, nor on one
 * raised from a mail, which can't fill them in). What's sent for any
 * other key (a field of the staff's own, an archived one, one that doesn't
 * exist) is left out: the form never asks those, and none is stored.
 *
 * @param db - The database.
 * @param filled - What was filled in, by field key.
 * @param options - Options.
 * @param options.required - Whether every required field must be filled in.
 * @returns The values to store with the request.
 * @throws {ServiceError} `invalid` when a required field isn't filled in
 *   (`errors.fields.required`), a choice doesn't fit (`errors.fields.oneChoice`,
 *   `errors.fields.unavailable`) or a value doesn't fit its field's kind or limits, naming the
 *   field (`errors.fields.number`, `day`, `yesNo`, `tooLong`, `text`).
 */
export async function checkRaisedFieldValues(
  db: DatabaseOrTransaction,
  filled: Readonly<Record<string, string | readonly string[] | null>>,
  { required }: { required: boolean },
): Promise<RaisedFieldValues> {
  const fields = await db
    .select({
      id: requestField.id,
      key: requestField.key,
      name: requestField.name,
      description: requestField.description,
      kind: requestField.kind,
      filledBy: requestField.filledBy,
      multiple: requestField.multiple,
      placement: requestField.placement,
      required: requestField.required,
    })
    .from(requestField)
    .where(and(isNull(requestField.archivedAt), eq(requestField.filledBy, 'company')))
    .orderBy(asc(requestField.position));
  const options = await optionsOf(
    db,
    fields.filter(({ kind }) => kind === 'choice').map(({ id }) => id),
  );
  const values: RaisedFieldValues['values'] = [];
  fields.forEach((field) => {
    const sent = Object.hasOwn(filled, field.key) ? (filled[field.key] ?? null) : null;
    const next = newValue(
      field,
      options.filter(({ fieldId }) => fieldId === field.id),
      [],
      sent,
    );
    if (next === null) {
      if (field.required && required) {
        throw new ServiceError('invalid', 'errors.fields.required', { field: field.name });
      }
      return;
    }
    values.push({ field, next });
  });
  return { values };
}

/**
 * Stores a new request's custom field values in the transaction that
 * raises it, without entries in the history: the request starts with them.
 * A field or an option archived since the values were checked is checked
 * again here, under a shared lock, so nothing archived is stored: such a
 * field is left out, such an option refused.
 *
 * @param tx - The raising transaction.
 * @param requestId - The new request.
 * @param raised - The checked values (`checkRaisedFieldValues`).
 * @throws {ServiceError} `invalid` when an option chosen was archived meanwhile
 *   (`errors.fields.unavailable`).
 */
export async function storeRaisedFieldValues(
  tx: DatabaseTransaction,
  requestId: string,
  raised: RaisedFieldValues,
): Promise<void> {
  if (raised.values.length === 0) {
    return;
  }
  const active = await tx
    .select({ id: requestField.id, name: requestField.name })
    .from(requestField)
    .where(
      and(
        inArray(
          requestField.id,
          raised.values.map(({ field }) => field.id),
        ),
        isNull(requestField.archivedAt),
      ),
    )
    .for('share');
  const optionIds = raised.values.flatMap(({ next }) => next.optionIds);
  const options =
    optionIds.length === 0
      ? []
      : await tx
          .select({ id: requestFieldOption.id, archivedAt: requestFieldOption.archivedAt })
          .from(requestFieldOption)
          .where(inArray(requestFieldOption.id, optionIds))
          .for('share');
  for (const { field, next } of raised.values) {
    const still = active.find(({ id }) => id === field.id);
    if (still) {
      if (
        next.optionIds.some((id) => options.find((option) => option.id === id)?.archivedAt !== null)
      ) {
        throw new ServiceError('invalid', 'errors.fields.unavailable', { field: still.name });
      }
      // eslint-disable-next-line no-await-in-loop -- one statement at a time on the transaction
      await storeValue(tx, requestId, field, next);
    }
  }
}
