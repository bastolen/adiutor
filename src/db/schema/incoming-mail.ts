/**
 * @file Drizzle schema for replies by email: the reply addresses emails about
 * requests are given (`src/server/requests/reply-addresses.ts`).
 */
import { boolean, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id, timestampTz } from './columns';
import { request } from './requests';

/**
 * A reply address an email about a request was given while incoming mail is
 * set up (`support+<token>@adiutor.dev`): a reply to it, from its person's
 * own address, is added to the request as them, as a reply or, for an email
 * that showed an internal note, as a note. Each email gets its own. Only the
 * token's SHA-256 hash is stored (`hashToken`); the token is in the email and
 * nowhere else. It works for 90 days, and the hourly `expired-sign-in-data`
 * job deletes it once it has expired.
 */
export const requestReplyAddress = pgTable(
  'request_reply_address',
  {
    id: id(),
    /** Whose replies it takes: the person the email went to. */
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The request a reply is added to. */
    requestId: uuid('request_id')
      .notNull()
      .references(() => request.id, { onDelete: 'cascade' }),
    /** Whether a reply becomes an internal note: the email showed one. */
    asNote: boolean('as_note').notNull(),
    /** The token's SHA-256 hash, in hex. */
    tokenHash: text('token_hash').notNull(),
    createdAt: createdAt(),
    /** When it stops working: 90 days after the email. */
    expiresAt: timestampTz('expires_at').notNull(),
    /** When a reply to it was last added to the request, if one was. */
    lastUsedAt: timestampTz('last_used_at'),
  },
  (table) => [
    uniqueIndex('request_reply_address_token_hash_idx').on(table.tokenHash),
    index('request_reply_address_user_idx').on(table.userId),
    index('request_reply_address_request_idx').on(table.requestId),
    index('request_reply_address_expires_at_idx').on(table.expiresAt),
  ],
);
