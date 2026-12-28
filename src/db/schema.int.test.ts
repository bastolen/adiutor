/**
 * @file Tests that the database follows the project's rules: UUIDv7 IDs, no
 * auto-increment columns, an index for every foreign key, a CHECK
 * constraint on every text column that only allows certain values, and no
 * empty yes-or-no columns.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createUser, inSequence, setupTestContext } from '../../tests/integration/helpers';

const { db } = setupTestContext();

describe('database rules', () => {
  it('has no auto-increment (serial or identity) columns in app tables', async () => {
    const { rows } = await db.execute(sql`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'
        and (column_default like 'nextval(%' or is_identity = 'YES')
    `);
    expect(rows).toEqual([]);
  });

  it('uses uuid primary keys everywhere', async () => {
    const { rows } = await db.execute<{ table_name: string; data_type: string }>(sql`
      select c.table_name, c.data_type
      from information_schema.table_constraints t
      join information_schema.key_column_usage k
        on k.constraint_name = t.constraint_name and k.table_schema = t.table_schema
      join information_schema.columns c
        on c.table_schema = k.table_schema and c.table_name = k.table_name and c.column_name = k.column_name
      where t.table_schema = 'public' and t.constraint_type = 'PRIMARY KEY'
    `);
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) => expect(row.data_type, row.table_name).toBe('uuid'));
  });

  it('generates time-ordered UUIDv7 IDs', async () => {
    // Created one after another on purpose: IDs must follow creation order.
    const ids = await inSequence([1, 2, 3], (n) => createUser(db, `user${n}@adiutor.test`));
    ids.forEach((id) => expect(id[14]).toBe('7'));
    expect([...ids].sort()).toEqual(ids);
  });

  it('has an index starting with every foreign key column', async () => {
    const { rows } = await db.execute<{ table_name: string; column_name: string }>(sql`
      select rel.relname as table_name, att.attname as column_name
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace ns on ns.oid = rel.relnamespace
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
      where con.contype = 'f' and ns.nspname = 'public'
        and not exists (
          select 1 from pg_index idx
          where idx.indrelid = con.conrelid and idx.indkey[0] = con.conkey[1]
        )
    `);
    expect(rows).toEqual([]);
  });

  /** The text columns that only allow certain values, each with its `_valid` check (`oneOf`). */
  const VALUE_CHECKS = [
    'api_token_scopes_valid',
    'app_error_route_type_valid',
    'app_error_source_valid',
    'brand_image_kind_valid',
    'company_copy_kind_valid',
    'company_copy_locale_valid',
    'company_copy_stage_valid',
    'company_copy_state_valid',
    'held_mail_kind_valid',
    'held_mail_problem_valid',
    'incoming_mail_outcome_valid',
    'invitation_locale_valid',
    'job_run_status_valid',
    'job_run_trigger_valid',
    'job_state_last_status_valid',
    'oauth_app_audience_valid',
    'oauth_app_kind_valid',
    'oauth_app_scopes_valid',
    'oauth_grant_scopes_valid',
    'project_company_level_valid',
    'project_description_format_valid',
    'project_label_tone_valid',
    'queued_job_status_valid',
    'request_answer_link_answer_valid',
    'request_attachment_content_type_valid',
    'request_attachment_preview_valid',
    'request_created_by_side_valid',
    'request_deadline_counting_valid',
    'request_deadline_kind_valid',
    'request_deadline_state_valid',
    'request_description_format_valid',
    'request_entry_author_side_valid',
    'request_entry_body_format_valid',
    'request_entry_kind_valid',
    'request_entry_via_valid',
    'request_field_filled_by_valid',
    'request_field_kind_valid',
    'request_field_placement_valid',
    'request_mention_side_valid',
    'request_participant_role_valid',
    'request_priority_valid',
    'request_status_valid',
    'request_text_version_body_format_valid',
    'request_text_version_edited_by_side_valid',
    'request_time_deleted_from_valid',
    'request_type_starting_priority_valid',
    'request_via_valid',
    'saved_reply_body_format_valid',
    'sla_target_counting_valid',
    'tag_tone_valid',
    'task_description_format_valid',
    'task_entry_body_format_valid',
    'task_entry_kind_valid',
    'task_entry_link_kind_valid',
    'task_link_kind_valid',
    'task_participant_role_valid',
    'task_priority_valid',
    'task_reminder_kind_valid',
    'task_status_valid',
    'task_text_version_body_format_valid',
    'webhook_delivery_last_error_valid',
    'webhook_delivery_status_valid',
    'webhook_events_valid',
    'webhook_format_valid',
    'webhook_turned_off_reason_valid',
  ];

  it('limits every text column with a fixed set of values to those values', async () => {
    const { rows } = await db.execute<{ name: string }>(sql`
      select con.conname as name
      from pg_constraint con
      join pg_namespace ns on ns.oid = con.connamespace
      where con.contype = 'c' and ns.nspname = 'public' and con.conname like '%\_valid'
      order by con.conname
    `);
    expect(rows.map(({ name }) => name)).toEqual(VALUE_CHECKS);
  });

  it('refuses a value outside the list, and leaves an optional column optional', async () => {
    /**
     * Stores an error with the given source and route type.
     *
     * @param source - Where it happened.
     * @param routeType - What the server was doing, if anything.
     * @returns The database's error code, or `stored`.
     */
    const store = async (source: string, routeType: string | null) => {
      try {
        await db.execute(
          sql`insert into app_error (reference, source, route_type) values ('TEST-0001', ${source}, ${routeType})`,
        );
        return 'stored';
      } catch (error) {
        return (error as { cause?: { code?: string } }).cause?.code ?? String(error);
      }
    };

    expect(await store('nowhere', null)).toBe('23514');
    expect(await store('server', 'somewhere')).toBe('23514');
    expect(await store('job', null)).toBe('stored');
  });

  it("keeps every yes-or-no column to yes or no, except Better Auth's own", async () => {
    const { rows } = await db.execute<{ name: string }>(sql`
      select table_name || '.' || column_name as name from information_schema.columns
      where table_schema = 'public' and data_type = 'boolean' and is_nullable = 'YES'
      order by name
    `);
    // Better Auth's two-step plugin declares the last two; the app's own are required, with a
    // default, except a custom field's yes-or-no value, one of the value columns of which exactly
    // one is set (`request_field_value_one_value`).
    expect(rows.map(({ name }) => name)).toEqual([
      'request_field_value.boolean_value',
      'two_factor.verified',
      'user.two_factor_enabled',
    ]);
  });

  it('refuses an empty yes-or-no and fills in its default', async () => {
    const userId = await createUser(db, 'jane@adiutor.test');
    /**
     * Empties one of the user's yes-or-no columns.
     *
     * @param column - The column.
     * @returns The database's error code, or `stored`.
     */
    const empty = async (column: string) => {
      try {
        await db.execute(
          sql`update "user" set ${sql.identifier(column)} = null where id = ${userId}`,
        );
        return 'stored';
      } catch (error) {
        return (error as { cause?: { code?: string } }).cause?.code ?? String(error);
      }
    };

    expect(await empty('allow_staff_sign_in')).toBe('23502');
    expect(await empty('request_emails')).toBe('23502');
    const { rows } = await db.execute<{ allow: boolean; emails: boolean }>(
      sql`select allow_staff_sign_in as allow, request_emails as emails from "user" where id = ${userId}`,
    );
    expect(rows).toEqual([{ allow: true, emails: true }]);
  });
});
