/**
 * @file Drizzle schema for the copies of a company's data (decision 0102):
 * one row per copy someone asked for, and what goes in its ZIP. The ZIP
 * itself is never stored: it's written from these rows while it's
 * downloaded, with the attached files read from the storage. Only
 * `src/server/company-copy/` writes these tables, and what's deleted for
 * good takes the copies that could hold it with it
 * (`src/server/forget-company-copies.ts`).
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  COMPANY_COPY_KINDS,
  COMPANY_COPY_STAGES,
  COMPANY_COPY_STATES,
} from '../../lib/company-copy';
import { DEFAULT_LOCALE, LOCALES } from '../../lib/i18n/locales';
import { user } from './auth';
import { createdAt, id, oneOf, timestampTz } from './columns';
import { company } from './companies';
import { requestAttachment } from './requests';

/**
 * A copy of a company's data. The `company-copy` job makes it a step at a
 * time: `stage` and `cursor` say where the next step goes on, and each step
 * moves them in the transaction that stores what it collected.
 */
export const companyCopy = pgTable(
  'company_copy',
  {
    id: id(),
    /** The company; its copies go with it. */
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    /** Who asked for it, while their account exists. */
    requestedBy: uuid('requested_by').references(() => user.id, { onDelete: 'set null' }),
    /** Whose copy it is: the company's, or the staff's (decision 0103). */
    kind: text('kind', { enum: COMPANY_COPY_KINDS }).default('company').notNull(),
    /** Whether it's being made, ready to download, or failed. */
    state: text('state', { enum: COMPANY_COPY_STATES }).default('making').notNull(),
    /** The language of its lists: its asker's when they asked, so all of it is in one. */
    locale: text('locale', { enum: LOCALES }).default(DEFAULT_LOCALE).notNull(),
    /** What the next step collects. */
    stage: text('stage', { enum: COMPANY_COPY_STAGES }).default('requests').notNull(),
    /**
     * The number the next step goes on after: a request's, or in the `projects`
     * stage a task's in the project `projectKey` names.
     */
    cursor: integer('cursor').default(0).notNull(),
    /**
     * In the `projects` stage, the key of the project the next step works on;
     * `null` to start with the first.
     */
    projectKey: text('project_key'),
    /** How many requests it holds so far. */
    requests: integer('requests').default(0).notNull(),
    /** How many tasks it holds so far. */
    tasks: integer('tasks').default(0).notNull(),
    /** How many parts its ZIP comes in, so far. */
    parts: integer('parts').default(1).notNull(),
    /** How many bytes the last part holds so far. */
    partSize: bigint('part_size', { mode: 'number' }).default(0).notNull(),
    /** How many bytes it holds in all, before the ZIP makes them smaller. */
    size: bigint('size', { mode: 'number' }).default(0).notNull(),
    createdAt: createdAt(),
    /** When it was ready or failed; `null` while it's being made. */
    finishedAt: timestampTz('finished_at'),
    /** Until when it's kept; `null` while it's being made. */
    endsAt: timestampTz('ends_at'),
  },
  (table) => [
    index('company_copy_company_idx').on(table.companyId, table.createdAt),
    index('company_copy_requested_by_idx').on(table.requestedBy),
    /** The hourly clean-up looks for what's over. */
    index('company_copy_ends_at_idx').on(table.endsAt),
    /** A company has at most one copy of each kind being made. */
    uniqueIndex('company_copy_making_idx')
      .on(table.companyId, table.kind)
      .where(sql`${table.state} = 'making'`),
    oneOf('company_copy_state_valid', table.state, COMPANY_COPY_STATES),
    oneOf('company_copy_kind_valid', table.kind, COMPANY_COPY_KINDS),
    oneOf('company_copy_locale_valid', table.locale, LOCALES),
    oneOf('company_copy_stage_valid', table.stage, COMPANY_COPY_STAGES),
    check(
      'company_copy_finished_fits',
      sql`(${table.state} = 'making') = (${table.finishedAt} is null) and (${table.finishedAt} is null) = (${table.endsAt} is null)`,
    ),
  ],
);

/**
 * Something in a copy's ZIP: a piece of text, or an attached file. Several
 * pieces with one path are one file, joined in the order they were stored
 * (their IDs), which is how a list grows a step at a time.
 */
export const companyCopyEntry = pgTable(
  'company_copy_entry',
  {
    id: id(),
    /** The copy it's in. */
    copyId: uuid('copy_id')
      .notNull()
      .references(() => companyCopy.id, { onDelete: 'cascade' }),
    /** Which part of the ZIP it's in, from 1. */
    part: integer('part').notNull(),
    /** Its path in the ZIP, cleaned (`zip-path.ts`). */
    path: text('path').notNull(),
    /** The text; `null` for an attached file. */
    content: text('content'),
    /** The attached file, which is read from the storage; `null` for a text. */
    attachmentId: uuid('attachment_id').references(() => requestAttachment.id, {
      onDelete: 'cascade',
    }),
  },
  (table) => [
    /** A part's contents, in the order they're written. */
    index('company_copy_entry_copy_idx').on(table.copyId, table.part, table.id),
    index('company_copy_entry_attachment_idx').on(table.attachmentId),
    check(
      'company_copy_entry_one_source',
      sql`(${table.content} is null) <> (${table.attachmentId} is null)`,
    ),
  ],
);
