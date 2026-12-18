/**
 * @file Drizzle schema for the links in emails about requests and tasks
 * that sign their recipient in (decisions 0036 and 0091,
 * `src/server/auth/request-links.ts`).
 */
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id, timestampTz } from './columns';
import { request } from './requests';
import { task } from './tasks';

/**
 * A link in an email about a request or a task (decision 0091): it signs the
 * person the email went to in and opens the request or the task, as often as it's used, until it expires. Each
 * email gets its own. Only the token's SHA-256 hash is stored (`hashToken`);
 * the token is in the email and nowhere else. A link is ended by setting its
 * end to now, whenever the user's trusted devices are forgotten (signing
 * out everywhere, a password change, ...), and the hourly
 * `expired-sign-in-data` job deletes it once it has ended.
 */
export const requestSignInLink = pgTable(
  'request_sign_in_link',
  {
    id: id(),
    /** Who it signs in: the person the email went to. */
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The request it opens; it signs in only while its person can read it. */
    requestId: uuid('request_id').references(() => request.id, { onDelete: 'cascade' }),
    /**
     * The task it opens instead, for an email about a task; it signs in only
     * while its person can read the task's project.
     */
    taskId: uuid('task_id').references(() => task.id, { onDelete: 'cascade' }),
    /** The token's SHA-256 hash, in hex. */
    tokenHash: text('token_hash').notNull(),
    createdAt: createdAt(),
    /** When it stops working: 14 days after the email, or when it was ended early. */
    expiresAt: timestampTz('expires_at').notNull(),
    /** When it last signed someone in, if it has. */
    lastUsedAt: timestampTz('last_used_at'),
  },
  (table) => [
    uniqueIndex('request_sign_in_link_token_hash_idx').on(table.tokenHash),
    index('request_sign_in_link_user_idx').on(table.userId),
    index('request_sign_in_link_request_idx').on(table.requestId),
    index('request_sign_in_link_task_idx').on(table.taskId),
    index('request_sign_in_link_expires_at_idx').on(table.expiresAt),
    /** A link opens a request or a task: exactly one. */
    check(
      'request_sign_in_link_one_target',
      sql`(${table.requestId} is null) <> (${table.taskId} is null)`,
    ),
  ],
);
