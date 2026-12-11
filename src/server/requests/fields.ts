/**
 * @file Custom fields (decision 0078): the facts the staff ask for and keep
 * on every request, which staff Admins add, edit, reorder, archive and
 * restore in Settings, with the options of a choice field. A field has a
 * key that never changes, which forms, the history and webhooks hold, and is
 * archived, never deleted. Its kind, who fills it in and whether a choice
 * takes several are fixed once it's added: stored values and their history
 * depend on them. A field the staff fill in is only ever read by readers
 * with `requests:view-internal`.
 */
import { asc, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { requestField, requestFieldOption } from '@/db/schema';
import { MAX_ACTIVE_FIELDS, MAX_FIELD_OPTIONS, MAX_FIELD_OPTIONS_KEPT } from '@/lib/input-rules';
import {
  type FieldFiller,
  type FieldKind,
  type FieldPlacement,
  fieldKeyFromName,
  fieldOptionKeyFromName,
} from '@/lib/requests';
import {
  fieldDescriptionSchema,
  fieldFillerSchema,
  fieldKindSchema,
  fieldNameSchema,
  fieldOptionNameSchema,
  fieldPlacementSchema,
  fieldSchema,
} from '@/lib/validation';

import {
  assertNotSignedInAs,
  assertPermission,
  getGlobalPermissions,
  getStaffPermissionsInCompanies,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, ServiceError } from '../errors';

/** An option of a choice field as the pages show it. */
export interface FieldOptionView {
  /** What forms, the history and webhooks hold, unique within its field. */
  key: string;
  /** Its name. */
  name: string;
  /** Whether it's archived: no longer offered, kept where it was chosen. */
  archived: boolean;
}

/** A custom field as the pages show it. */
export interface RequestFieldView {
  /** What forms, the history and webhooks hold. */
  key: string;
  /** Its name. */
  name: string;
  /** What it's for, its hint; empty when there's none. */
  description: string;
  /** What kind of value it holds. */
  kind: FieldKind;
  /** Who fills it in. */
  filledBy: FieldFiller;
  /** Whether a request is raised only with it filled in. */
  required: boolean;
  /** Whether a choice field takes several choices. */
  multiple: boolean;
  /** Where it shows on a request's page. */
  placement: FieldPlacement;
  /** Whether it's archived: offered nowhere, its values kept. */
  archived: boolean;
  /** A choice field's options in their order, archived ones too; empty for other kinds. */
  options: FieldOptionView[];
}

/** An option as the field's form sends it: an existing one by its key, a new one without. */
export interface FieldOptionInput {
  /** The option's key; left out for a new option. */
  key?: string;
  /** Its name. */
  name: string;
  /** Whether it's to be archived. */
  archived?: boolean;
}

/** What the staff fill in for a field, whenever they save it. */
interface FieldInput {
  /** Its name. */
  name: string;
  /** What it's for, shown as its hint; may be empty. */
  description: string;
  /** Whether a request is raised only with it filled in (only for a field the company fills in). */
  required: boolean;
  /** Where it shows (`FIELD_PLACEMENTS`). */
  placement: string;
  /**
   * A choice field's options in their new order (ignored for other kinds).
   * Existing options left out keep their state, after the ones sent.
   */
  options: readonly FieldOptionInput[];
}

/** What the staff fill in for a new field: also what's fixed once it's added. */
interface NewFieldInput extends FieldInput {
  /** Its kind (`FIELD_KINDS`). */
  kind: string;
  /** Who fills it in (`FIELD_FILLERS`). */
  filledBy: string;
  /** Whether a choice field takes several choices (ignored for other kinds). */
  multiple: boolean;
}

/**
 * Whether a reader sees the fields the staff fill in: only readers with
 * `requests:view-internal`, like everything else meant for the staff.
 *
 * @param actor - The reader.
 * @returns Whether they see the staff's fields.
 */
export function seesStaffFields(actor: Actor): boolean {
  return getStaffPermissionsInCompanies(actor).has('requests:view-internal');
}

/**
 * The options of some fields, each field's in their order.
 *
 * @param db - The database.
 * @param fieldIds - The fields.
 * @returns Each field's options by its ID; a field without options is left out.
 */
async function optionsOf(
  db: DatabaseOrTransaction,
  fieldIds: readonly string[],
): Promise<Map<string, FieldOptionView[]>> {
  const byField = new Map<string, FieldOptionView[]>();
  if (fieldIds.length === 0) {
    return byField;
  }
  const rows = await db
    .select({
      fieldId: requestFieldOption.fieldId,
      key: requestFieldOption.key,
      name: requestFieldOption.name,
      archivedAt: requestFieldOption.archivedAt,
    })
    .from(requestFieldOption)
    .where(inArray(requestFieldOption.fieldId, [...fieldIds]))
    .orderBy(asc(requestFieldOption.fieldId), asc(requestFieldOption.position));
  rows.forEach(({ fieldId, archivedAt, ...option }) => {
    const options = byField.get(fieldId) ?? [];
    options.push({ ...option, archived: archivedAt !== null });
    byField.set(fieldId, options);
  });
  return byField;
}

/**
 * Lists every custom field in its order, archived ones too, with their
 * options, for everyone who reads requests: Settings shows them all, the
 * forms offer the active ones, and a request and its history name every
 * field it has. The fields the staff fill in only for readers with
 * `requests:view-internal`.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns The fields, in order.
 */
export async function listRequestFields(
  ctx: ServiceContext,
  actor: Actor,
): Promise<RequestFieldView[]> {
  const rows = await ctx.db
    .select({
      id: requestField.id,
      key: requestField.key,
      name: requestField.name,
      description: requestField.description,
      kind: requestField.kind,
      filledBy: requestField.filledBy,
      required: requestField.required,
      multiple: requestField.multiple,
      placement: requestField.placement,
      archivedAt: requestField.archivedAt,
    })
    .from(requestField)
    .where(seesStaffFields(actor) ? undefined : eq(requestField.filledBy, 'company'))
    .orderBy(asc(requestField.position));
  const options = await optionsOf(
    ctx.db,
    rows.filter(({ kind }) => kind === 'choice').map(({ id }) => id),
  );
  return rows.map(({ id, archivedAt, ...field }) => ({
    ...field,
    archived: archivedAt !== null,
    options: options.get(id) ?? [],
  }));
}

/**
 * Checks that the actor may manage fields: a staff Admin, not signed in as
 * someone else. Managing fields is staff settings, like request types.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `signed_in_as`, or `forbidden` without `staff:manage`.
 */
function assertManagesFields(actor: Actor): void {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
}

/** An option as the form sent it, checked. */
interface ParsedOption {
  /** Its key, for an existing option. */
  key: string | undefined;
  /** Its name, cleaned. */
  name: string;
  /** Whether it's to be archived. */
  archived: boolean;
}

/**
 * Validates the options the form sent for a choice field.
 *
 * @param options - The options as sent.
 * @returns The cleaned options.
 * @throws {ServiceError} `invalid` when it sent more than a field keeps (`errors.fields.tooManyKept`).
 * @throws {ZodError} When a name or key isn't valid.
 */
function parseOptions(options: readonly FieldOptionInput[]): ParsedOption[] {
  if (options.length > MAX_FIELD_OPTIONS_KEPT) {
    throw new ServiceError('invalid', 'errors.fields.tooManyKept', {
      maximum: MAX_FIELD_OPTIONS_KEPT,
    });
  }
  return options.map((option) => ({
    key: option.key === undefined ? undefined : fieldSchema.parse(option.key),
    name: fieldOptionNameSchema.parse(option.name),
    archived: option.archived === true,
  }));
}

/**
 * Validates what the staff filled in for a field, whenever they save it.
 *
 * @param input - The form's fields.
 * @param filledBy - Who fills the field in: only a field the company fills in can be required.
 * @returns The cleaned values.
 * @throws {ZodError} When a field isn't valid.
 */
function parseFieldInput(input: FieldInput, filledBy: FieldFiller) {
  return {
    name: fieldNameSchema.parse(input.name),
    description: fieldDescriptionSchema.parse(input.description),
    required: filledBy === 'company' && input.required === true,
    placement: fieldPlacementSchema.parse(input.placement),
  };
}

/**
 * Locks every field, in their order: adding and moving change the places of
 * fields, and adding and restoring count the active ones, so these changes
 * take turns. There are at most a few dozen fields.
 *
 * @param tx - The change's transaction.
 * @returns Every field, in order, as it is now.
 */
async function lockFields(tx: DatabaseTransaction) {
  return tx
    .select({
      id: requestField.id,
      key: requestField.key,
      name: requestField.name,
      description: requestField.description,
      kind: requestField.kind,
      filledBy: requestField.filledBy,
      required: requestField.required,
      placement: requestField.placement,
      position: requestField.position,
      archivedAt: requestField.archivedAt,
    })
    .from(requestField)
    .orderBy(asc(requestField.position))
    .for('update');
}

/**
 * Finds a field among the locked ones.
 *
 * @param fields - The locked fields.
 * @param key - The field's key, as the form sent it.
 * @returns The field.
 * @throws {ServiceError} `not_found` when there's no such field.
 */
function findField<T extends { key: string }>(fields: readonly T[], key: string): T {
  const parsed = fieldSchema.safeParse(key);
  const found = parsed.success ? fields.find((each) => each.key === parsed.data) : undefined;
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Checks that one more field may be active.
 *
 * @param fields - The locked fields.
 * @throws {ServiceError} `invalid` when {@link MAX_ACTIVE_FIELDS} are already (`errors.fields.tooMany`).
 */
function assertRoomForField(fields: readonly { archivedAt: Date | null }[]): void {
  if (fields.filter(({ archivedAt }) => archivedAt === null).length >= MAX_ACTIVE_FIELDS) {
    throw new ServiceError('invalid', 'errors.fields.tooMany', { maximum: MAX_ACTIVE_FIELDS });
  }
}

/**
 * Runs a change that stores a field's name, telling a name another field
 * has already (in any capitals) apart from other failures. The unique index
 * on the name decides it, so two staff Admins choosing one name at once
 * can't both get it; any other unique violation is a fault and is thrown as
 * it is.
 *
 * @param change - The change, a whole transaction.
 * @returns What the change returns.
 * @throws {ServiceError} `invalid` when the name is taken (`errors.fields.nameTaken`).
 */
async function refusingTakenName<T>(change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (isUniqueViolation(error, 'request_field_name_idx')) {
      throw new ServiceError('invalid', 'errors.fields.nameTaken');
    }
    throw error;
  }
}

/**
 * Locks a field's options, in their order.
 *
 * @param tx - The change's transaction.
 * @param fieldId - The field.
 * @returns Its options, as they are now.
 */
async function lockOptions(tx: DatabaseTransaction, fieldId: string) {
  return tx
    .select({
      id: requestFieldOption.id,
      key: requestFieldOption.key,
      name: requestFieldOption.name,
      archivedAt: requestFieldOption.archivedAt,
    })
    .from(requestFieldOption)
    .where(eq(requestFieldOption.fieldId, fieldId))
    .orderBy(asc(requestFieldOption.position))
    .for('update');
}

/** An option as it is when a save of its field is done. */
interface SavedOption {
  /** The existing option's ID, or `undefined` for a new one. */
  id: string | undefined;
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
  /** Whether it's archived. */
  archived: boolean;
  /** When it was archived, if it was before this save and stays so. */
  archivedAt: Date | null;
}

/**
 * Works out a choice field's options after a save: the ones sent, in their
 * order, then the existing ones it left out, as they were. A new option
 * gets a key from its name, unlike any its field has had.
 *
 * @param existing - The field's options, locked, in their order.
 * @param sent - The options the form sent, checked.
 * @returns The options, in their new order.
 * @throws {ServiceError} `not_found` for a key the field has no option with (or sent twice),
 *   `invalid` when two options have one name (`errors.fields.optionNameTaken`), when there'd be no
 *   active option (`errors.fields.noOptions`), too many (`errors.fields.tooManyOptions`) or too many
 *   kept (`errors.fields.tooManyKept`).
 */
function optionsAfterSave(
  existing: readonly { id: string; key: string; name: string; archivedAt: Date | null }[],
  sent: readonly ParsedOption[],
): SavedOption[] {
  const byKey = new Map(existing.map((option) => [option.key, option]));
  const keys = new Set(existing.map(({ key }) => key));
  const used = new Set<string>();
  const saved: SavedOption[] = sent.map((option) => {
    if (option.key === undefined) {
      const key = fieldOptionKeyFromName(option.name, (candidate) => keys.has(candidate));
      keys.add(key);
      return { id: undefined, key, name: option.name, archived: option.archived, archivedAt: null };
    }
    const found = byKey.get(option.key);
    if (!found || used.has(found.key)) {
      throw notFoundError();
    }
    used.add(found.key);
    return {
      id: found.id,
      key: found.key,
      name: option.name,
      archived: option.archived,
      archivedAt: option.archived ? found.archivedAt : null,
    };
  });
  existing
    .filter(({ key }) => !used.has(key))
    .forEach(({ archivedAt, ...option }) =>
      saved.push({ ...option, archived: archivedAt !== null, archivedAt }),
    );
  if (saved.length > MAX_FIELD_OPTIONS_KEPT) {
    throw new ServiceError('invalid', 'errors.fields.tooManyKept', {
      maximum: MAX_FIELD_OPTIONS_KEPT,
    });
  }
  const names = new Set(saved.map(({ name }) => name.toLocaleLowerCase('en-US')));
  if (names.size !== saved.length) {
    throw new ServiceError('invalid', 'errors.fields.optionNameTaken');
  }
  const active = saved.filter(({ archived }) => !archived).length;
  if (active === 0) {
    throw new ServiceError('invalid', 'errors.fields.noOptions');
  }
  if (active > MAX_FIELD_OPTIONS) {
    throw new ServiceError('invalid', 'errors.fields.tooManyOptions', {
      maximum: MAX_FIELD_OPTIONS,
    });
  }
  return saved;
}

/**
 * Stores a choice field's options as {@link optionsAfterSave} worked them
 * out: their names, whether they're archived (keeping when an option was
 * archived) and their places. The places go through negative ones first,
 * and the names through throwaway ones (a control character, which no
 * name can hold, before the option's ID), since no two options of a field
 * may share a place or a name even for a moment: two options may swap
 * names, or pass them along in a chain.
 *
 * @param tx - The change's transaction.
 * @param fieldId - The field.
 * @param options - Its options, in their new order.
 */
async function storeOptions(
  tx: DatabaseTransaction,
  fieldId: string,
  options: readonly SavedOption[],
): Promise<void> {
  await tx
    .update(requestFieldOption)
    .set({
      position: sql`-${requestFieldOption.position}`,
      name: sql`chr(1) || ${requestFieldOption.id}::text`,
    })
    .where(eq(requestFieldOption.fieldId, fieldId));
  // One statement per option keeps each one's place and name apart; a field has at most a few dozen.
  for (const [index, option] of options.entries()) {
    const archivedAt = option.archived ? (option.archivedAt ?? sql`now()`) : null;
    if (option.id === undefined) {
      // eslint-disable-next-line no-await-in-loop -- each option's place must be free first
      await tx.insert(requestFieldOption).values({
        fieldId,
        key: option.key,
        name: option.name,
        position: index + 1,
        archivedAt,
      });
    } else {
      // eslint-disable-next-line no-await-in-loop -- each option's place must be free first
      await tx
        .update(requestFieldOption)
        .set({ name: option.name, position: index + 1, archivedAt })
        .where(eq(requestFieldOption.id, option.id));
    }
  }
}

/**
 * The options as the audit log records them: key, name and whether archived.
 *
 * @param options - The options.
 * @returns What the log holds of them.
 */
function auditedOptions(options: readonly { key: string; name: string; archived: boolean }[]) {
  return options.map(({ key, name, archived }) => ({ key, name, archived }));
}

/**
 * Adds a custom field at the end of the list. Its key comes from its name
 * (`fieldKeyFromName`), unlike any key a field has ever had; a choice field
 * gets its options, each with a key from its name. Adds take turns through a
 * transaction-scoped advisory lock: before the first field there are no rows
 * to lock, and two names with one key would otherwise both pick it at once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The field: its name, hint, kind, who fills it in, whether it's required, whether a
 *   choice takes several, where it shows and a choice field's options.
 * @returns The new field's key.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `invalid` when another field has the name
 *   (`errors.fields.nameTaken`), too many fields are active (`errors.fields.tooMany`), or the
 *   options don't fit (see {@link optionsAfterSave}).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addRequestField(
  ctx: ServiceContext,
  actor: Actor,
  input: NewFieldInput,
): Promise<{ key: string }> {
  assertManagesFields(actor);
  const kind = fieldKindSchema.parse(input.kind);
  const filledBy = fieldFillerSchema.parse(input.filledBy);
  const values = {
    ...parseFieldInput(input, filledBy),
    kind,
    filledBy,
    multiple: kind === 'choice' && input.multiple === true,
  };
  const sent = kind === 'choice' ? parseOptions(input.options) : [];
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('request-field-add', 0))`);
      const fields = await lockFields(tx);
      assertRoomForField(fields);
      const options = kind === 'choice' ? optionsAfterSave([], sent) : [];
      const keys = new Set(fields.map(({ key }) => key));
      const key = fieldKeyFromName(values.name, (candidate) => keys.has(candidate));
      const position = Math.max(0, ...fields.map((field) => field.position)) + 1;
      const [added] = await tx
        .insert(requestField)
        .values({ ...values, key, position })
        .returning({ id: requestField.id });
      if (!added) {
        throw new Error('The field was not stored.');
      }
      await storeOptions(tx, added.id, options);
      await recordEvent(
        ctx,
        {
          action: 'request_field_added',
          actorUserId: actor.id,
          details: { field: key, ...values, options: auditedOptions(options) },
        },
        tx,
      );
      return { key };
    }),
  );
}

/**
 * Changes a field's name, hint, whether it's required, where it shows and a
 * choice field's options (added, renamed, reordered, archived or restored).
 * Its key, kind, who fills it in and whether a choice takes several stay, so
 * the values stored for it, their history and webhooks keep meaning what
 * they meant; a field that becomes required is so for requests raised from
 * now on.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The field's key, and its new fields.
 * @param input.field - The field's key.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such field (or
 *   option), `invalid` when another field has the name (`errors.fields.nameTaken`) or the options
 *   don't fit (see {@link optionsAfterSave}).
 * @throws {ZodError} When a field isn't valid.
 */
export async function updateRequestField(
  ctx: ServiceContext,
  actor: Actor,
  input: FieldInput & { field: string },
): Promise<{ changed: boolean }> {
  assertManagesFields(actor);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const found = findField(await lockFields(tx), input.field);
      const to = parseFieldInput(input, found.filledBy);
      const choice = found.kind === 'choice';
      const existing = choice ? await lockOptions(tx, found.id) : [];
      const options = choice ? optionsAfterSave(existing, parseOptions(input.options)) : [];
      const optionsBefore = auditedOptions(
        existing.map(({ archivedAt, ...option }) => ({ ...option, archived: archivedAt !== null })),
      );
      const optionsAfter = auditedOptions(options);
      const from = {
        name: found.name,
        description: found.description,
        required: found.required,
        placement: found.placement,
      };
      if (
        from.name === to.name &&
        from.description === to.description &&
        from.required === to.required &&
        from.placement === to.placement &&
        JSON.stringify(optionsBefore) === JSON.stringify(optionsAfter)
      ) {
        return { changed: false };
      }
      await tx
        .update(requestField)
        .set({ ...to, updatedAt: sql`now()` })
        .where(eq(requestField.id, found.id));
      if (choice) {
        await storeOptions(tx, found.id, options);
      }
      await recordEvent(
        ctx,
        {
          action: 'request_field_changed',
          actorUserId: actor.id,
          details: {
            field: found.key,
            from: { ...from, ...(choice && { options: optionsBefore }) },
            to: { ...to, ...(choice && { options: optionsAfter }) },
          },
        },
        tx,
      );
      return { changed: true };
    }),
  );
}

/**
 * Moves a field one place up or down in the list, by swapping places with
 * its neighbour (archived fields keep their places too). A field that's
 * first or last already stays where it is. Not an audit event: it changes
 * no request.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The field's key and the direction.
 * @param input.field - The field's key.
 * @param input.direction - `up` or `down`.
 * @returns Whether it moved.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such field.
 */
export async function moveRequestField(
  ctx: ServiceContext,
  actor: Actor,
  input: { field: string; direction: string },
): Promise<{ moved: boolean }> {
  assertManagesFields(actor);
  if (input.direction !== 'up' && input.direction !== 'down') {
    throw notFoundError();
  }
  return ctx.db.transaction(async (tx) => {
    const fields = await lockFields(tx);
    const found = findField(fields, input.field);
    const index = fields.indexOf(found);
    const neighbour = fields[input.direction === 'up' ? index - 1 : index + 1];
    if (!neighbour) {
      return { moved: false };
    }
    // Through a free place (0), since no two fields may share one even for a moment.
    await tx.update(requestField).set({ position: 0 }).where(eq(requestField.id, found.id));
    await tx
      .update(requestField)
      .set({ position: found.position })
      .where(eq(requestField.id, neighbour.id));
    await tx
      .update(requestField)
      .set({ position: neighbour.position })
      .where(eq(requestField.id, found.id));
    return { moved: true };
  });
}

/**
 * Archives or restores a field: archived, it's offered nowhere and hides
 * from requests, and the values stored for it stay; restored, they show
 * again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param key - The field's key.
 * @param archived - Whether it's to be archived (or restored).
 * @returns Whether it changed (it may have been so already), and the field's name, for the
 *   confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such field,
 *   `invalid` when restoring it would make too many active (`errors.fields.tooMany`).
 */
async function setArchived(
  ctx: ServiceContext,
  actor: Actor,
  key: string,
  archived: boolean,
): Promise<{ changed: boolean; name: string }> {
  assertManagesFields(actor);
  return ctx.db.transaction(async (tx) => {
    const fields = await lockFields(tx);
    const found = findField(fields, key);
    if ((found.archivedAt !== null) === archived) {
      return { changed: false, name: found.name };
    }
    if (!archived) {
      assertRoomForField(fields);
    }
    await tx
      .update(requestField)
      .set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(requestField.id, found.id));
    await recordEvent(
      ctx,
      {
        action: archived ? 'request_field_archived' : 'request_field_restored',
        actorUserId: actor.id,
        details: { field: found.key, name: found.name },
      },
      tx,
    );
    return { changed: true, name: found.name };
  });
}

/**
 * Archives a field: it's offered nowhere and hides from requests. The values
 * stored for it stay, and the history still names it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The field's key.
 * @param input.field - The field's key.
 * @returns Whether it changed (it may have been archived already), and the field's name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such field.
 */
export async function archiveRequestField(
  ctx: ServiceContext,
  actor: Actor,
  input: { field: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.field, true);
}

/**
 * Restores an archived field, so it's offered again and its values show.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The field's key.
 * @param input.field - The field's key.
 * @returns Whether it changed (it may not have been archived), and the field's name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such field,
 *   `invalid` when too many fields are active already (`errors.fields.tooMany`).
 */
export async function restoreRequestField(
  ctx: ServiceContext,
  actor: Actor,
  input: { field: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.field, false);
}
