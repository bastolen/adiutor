/**
 * @file Drizzle schema for replies by email (decision 0072): the reply
 * addresses emails about requests are given
 * (`src/server/requests/reply-addresses.ts`), the mails that answered one
 * (`src/server/incoming-mail/take-mail.ts`), so none is taken twice, and the
 * tries at mails still in the mailbox
 * (`src/server/incoming-mail/read-incoming-mail.ts`), so one that can't be
 * read is set aside rather than holding up the rest; and the mails to the
 * plain address held until their person confirms them, with their files
 * (`src/server/incoming-mail/hold-mail.ts`, decision 0075).
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  HELD_MAIL_KINDS,
  HELD_MAIL_PROBLEMS,
  INCOMING_MAIL_OUTCOMES,
  type LeftOutFiles,
} from '../../lib/incoming-mail';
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

/**
 * A mail to the plain support address, from the address of an account that
 * may raise requests, held until its person confirms it (decision 0075):
 * anyone can write any `From` line, so nothing is raised until they press the
 * button on the page the link in an email to their account's own address
 * opens. Holds what the request is raised from, as the mail had it; the
 * mail's files are kept apart, in `held_mail_file`, until then. Only the
 * link's SHA-256 hash is stored (`hashToken`), made when its email is sent.
 * The link works for 7 days (`HELD_MAIL_DAYS`; ended sooner, like reply
 * addresses, when its person signs out everywhere or changes how they sign
 * in, or incoming mail is turned off), and the hourly `expired-sign-in-data`
 * job deletes the mail 30 days after it expired or was used. A mail is
 * stored with its files' rows before its files are written, and counts as
 * held only once they are (`heldAt`); one a stopped run left unfinished is
 * deleted by the same job after an hour, and its files by `attachment-files`.
 */
export const heldMail = pgTable(
  'held_mail',
  {
    id: id(),
    /** Whose mail it is: the account its `From` line named. */
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** What it becomes once it's confirmed (`HELD_MAIL_KINDS`). */
    kind: text('kind', { enum: HELD_MAIL_KINDS }).notNull(),
    /** The request a reply is added to; `null` for a new request. */
    requestId: uuid('request_id').references(() => request.id, { onDelete: 'cascade' }),
    /**
     * The title it's raised with (`heldTitle`); `null` once it's used or
     * expired, when nothing reads it any more.
     */
    title: text('title'),
    /**
     * Its text, as Markdown that shows it as it was (`literalMarkdown`);
     * `null` with a problem, and once it's used or expired, like its title.
     */
    body: text('body'),
    /** Why it can't be raised (`HELD_MAIL_PROBLEMS`); `null` when it can. */
    problem: text('problem', { enum: HELD_MAIL_PROBLEMS }),
    /**
     * Its files that were left out, by name: when it was held, and, once it's
     * confirmed, those refused then too, for its page to name.
     */
    leftOut: jsonb('left_out').$type<LeftOutFiles>(),
    /** The link's token's SHA-256 hash, in hex; `null` until its email is sent. */
    tokenHash: text('token_hash'),
    createdAt: createdAt(),
    /**
     * When it was held, once its files were written to the storage; `null`
     * while they're being written, or when the run that held it stopped.
     */
    heldAt: timestampTz('held_at'),
    /** When its link stops working: 7 days after it came, or when it was ended. */
    expiresAt: timestampTz('expires_at').notNull(),
    /** When its person confirmed it. */
    usedAt: timestampTz('used_at'),
    /** The request it was raised as, or added to, once it's confirmed. */
    raisedRequestId: uuid('raised_request_id').references(() => request.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('held_mail_token_hash_idx').on(table.tokenHash),
    index('held_mail_user_idx').on(table.userId),
    index('held_mail_request_idx').on(table.requestId),
    index('held_mail_raised_request_idx').on(table.raisedRequestId),
    index('held_mail_expires_at_idx').on(table.expiresAt),
    oneOf('held_mail_kind_valid', table.kind, HELD_MAIL_KINDS),
    oneOf('held_mail_problem_valid', table.problem, HELD_MAIL_PROBLEMS),
    /** A reply names its request, and a new request none. */
    check(
      'held_mail_request_fits',
      sql`(${table.kind} = 'reply') = (${table.requestId} is not null)`,
    ),
    /** Text to raise exactly when nothing stops it, unless its title and text were cleared. */
    check(
      'held_mail_body_fits',
      sql`(${table.title} is null and ${table.body} is null) or (${table.title} is not null and (${table.body} is null) = (${table.problem} is not null))`,
    ),
  ],
);

/**
 * A file of a held mail, kept in the storage under its own key
 * (`heldFileKey`) until the mail is confirmed: then it's uploaded as the
 * mail's person, with every rule of an upload, and deleted from here. Only
 * files that pass the checks that need no reading are kept (attaching is on,
 * a type by its name, not empty, not too large, at most 10). The hourly
 * `attachment-files` job deletes the files of a mail once it was confirmed or
 * expired, of one left unfinished for an hour (`heldAt`), and of one that's
 * gone (its account or request deleted, or a hold that didn't finish), whose
 * row is kept until then for it to find. Its row is stored before its file is
 * written, so no file is ever in the storage without a row.
 */
export const heldMailFile = pgTable(
  'held_mail_file',
  {
    id: id(),
    /** The mail it came with; `null` once the mail is deleted, until its file is. */
    heldMailId: uuid('held_mail_id').references(() => heldMail.id, { onDelete: 'set null' }),
    /** Its name, as the mail gave it (`mailFileName`). */
    name: text('name').notNull(),
    /** Its size, in bytes. */
    size: integer('size').notNull(),
    /** Where it came in the mail, from 0. */
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('held_mail_file_held_mail_idx').on(table.heldMailId)],
);
