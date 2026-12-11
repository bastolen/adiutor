/**
 * @file Drizzle schema for replies by email (decision 0072): the reply
 * addresses emails about requests are given
 * (`src/server/requests/reply-addresses.ts`), the mails that answered one
 * (`src/server/incoming-mail/take-mail.ts`), so none is taken twice, and the
 * tries at mails still in the mailbox
 * (`src/server/incoming-mail/read-incoming-mail.ts`), so one that can't be
 * read is set aside rather than holding up the rest.
 */
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { INCOMING_MAIL_OUTCOMES, type LeftOutFiles } from '../../lib/incoming-mail';
import { user } from './auth';
import { createdAt, id, oneOf, timestampTz } from './columns';
import { request } from './requests';

/**
 * A reply address an email about a request was given while incoming mail is
 * set up (`support+<token>@adiutor.dev`): a reply to it, from its person's
 * own address, is added to the request as them, as a reply or, for an email
 * that showed an internal note, as a note. Each email gets its own. Only the
 * token's SHA-256 hash is stored (`hashToken`); the token is in the email and
 * nowhere else. It works for 30 days (it's ended sooner, by setting when it
 * stops working to now, when its person signs out everywhere or changes how
 * they sign in, or incoming mail is turned off), and the hourly `expired-sign-in-data`
 * job deletes it 30 days after that: until then, a late reply to it is
 * answered with why it wasn't added.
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
    /** When it stops working: 30 days after the email, or when it was ended. */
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

/**
 * A mail that answered a reply address, added to its request or refused, so
 * a mail read again (the job stopped before moving it out of the inbox) is
 * never added twice or answered twice. Written in the transaction that adds
 * the reply or queues the notice. Kept 60 days (the daily `retention`
 * job), as long as a mail to its reply address is read at all, so one sent
 * again is still known; a mail is moved to the Processed folder once it's
 * read.
 */
export const incomingMail = pgTable(
  'incoming_mail',
  {
    id: id(),
    /**
     * The SHA-256 hash, in hex, of the reply address's ID with the mail's
     * `Message-ID`, or with the whole mail when it has none: one sender can't
     * hold up another's mail by sending one with its `Message-ID` first.
     */
    mailHash: text('mail_hash').notNull(),
    /** What it became (`INCOMING_MAIL_OUTCOMES`). */
    outcome: text('outcome', { enum: INCOMING_MAIL_OUTCOMES }).notNull(),
    /**
     * The files of an added reply that were left out, by name, for the
     * notice that tells its person (`reply-notice`): kept only until it's
     * sent, then cleared; `null` when none was, or once it's sent.
     */
    leftOut: jsonb('left_out').$type<LeftOutFiles>(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('incoming_mail_mail_hash_idx').on(table.mailHash),
    index('incoming_mail_created_at_idx').on(table.createdAt),
    oneOf('incoming_mail_outcome_valid', table.outcome, INCOMING_MAIL_OUTCOMES),
  ],
);

/**
 * How often the job has started on a mail still in the mailbox: counted
 * before each try, and deleted once the mail is moved to the Processed
 * folder. A mail tried `MAX_MAIL_ATTEMPTS` times without being moved (its
 * download runs out of time, or taking it fails every time) is moved there
 * unread, so the mails behind it are read. Rows left behind, for a mail
 * someone took out of the mailbox, are deleted by the daily `retention` job
 * after 7 days.
 */
export const incomingMailAttempt = pgTable(
  'incoming_mail_attempt',
  {
    id: id(),
    /**
     * The SHA-256 hash, in hex, of how the mailbox knows the mail
     * (`WaitingMail.key`: the server, user, UIDVALIDITY and UID).
     */
    mailKey: text('mail_key').notNull(),
    /** How many times the job has started on it. */
    attempts: integer('attempts').notNull().default(0),
    /** When it last started on it. */
    lastAttemptAt: timestampTz('last_attempt_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('incoming_mail_attempt_mail_key_idx').on(table.mailKey),
    index('incoming_mail_attempt_last_attempt_at_idx').on(table.lastAttemptAt),
  ],
);
