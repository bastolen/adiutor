/**
 * @file The daily job that deletes what Adiutor keeps only for a while:
 * audit events after a year, sign-in errors and other recorded errors after
 * 7 days, and the history of job runs, the queued jobs that are done
 * (or given up, or discarded) and the deliveries to webhooks after 30 days,
 * the notes of mails taken from the mailbox for replies after 60, the
 * counts of tries at mails no longer in the mailbox after 7, the answers
 * kept for changes through the API sent again after 24 hours, and of OAuth
 * (decision 0086) an app's access tokens a week after they expire, and its
 * codes and refresh tokens a day after they expire, used or not. It also ends
 * the connections whose code expired unexchanged, which never gave out a
 * token. It
 * deletes in chunks until its deadline, so a large backlog is cleared over
 * several runs.
 */
import { and, isNotNull, lt, ne, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';

import type { Database } from '@/db';
import {
  apiIdempotency,
  apiToken,
  appError,
  auditEvent,
  incomingMail,
  incomingMailAttempt,
  jobRun,
  oauthCode,
  oauthRefreshToken,
  queuedJob,
  signInError,
  webhookDelivery,
} from '@/db/schema';
import { EXPIRED_REPLY_ADDRESS_DAYS, REPLY_ADDRESS_DAYS } from '@/lib/incoming-mail';

import { IDEMPOTENCY_RETENTION_HOURS } from '../../api';
import { APP_ERROR_RETENTION_DAYS } from '../../app-errors';
import { SIGN_IN_ERROR_RETENTION_DAYS } from '../../auth/sign-in-errors';
import { endUnexchangedConnections } from '../../oauth';
import { defineRecurringJob } from '../define';

/** How long audit events are kept, in days. */
const AUDIT_RETENTION_DAYS = 365;

/** How long the history of job runs, and queued jobs that are done, are kept, in days. */
const JOB_HISTORY_RETENTION_DAYS = 30;

/**
 * How long the note of a mail taken from the mailbox for replies is kept, in
 * days: as long as a mail to its reply address is read at all (it works for
 * 30 days and is refused as expired for 30 more), so a mail put back in the
 * inbox, or sent again, is never added twice.
 */
const INCOMING_MAIL_RETENTION_DAYS = REPLY_ADDRESS_DAYS + EXPIRED_REPLY_ADDRESS_DAYS;

/**
 * How long a count of tries at a mail is kept after the last try, in days: a
 * mail still in the inbox is tried every tick, so one untried this long was
 * taken out of the mailbox without the job.
 */
const MAIL_ATTEMPT_RETENTION_DAYS = 7;

/**
 * How long an app's access token is kept after it expires, in days: past the
 * 24 hours its `Idempotency-Key`s count (they go with it), and nobody lists
 * it. A personal token keeps its row.
 */
const APP_TOKEN_RETENTION_DAYS = 7;

/**
 * How long an authorization code or refresh token is kept once it has
 * expired, in days. A used one is kept until then too, however long ago it was
 * used: one sent again must still be known as used, and end its connection,
 * rather than unknown (decision 0086). A code expires within minutes, a
 * refresh token within 90 days or at its connection's end.
 */
const OAUTH_SECRET_RETENTION_DAYS = 1;

/**
 * How many rows one statement deletes at most, so a large backlog never
 * holds its locks, or the database, for long.
 */
export const RETENTION_CHUNK_ROWS = 10_000;

/**
 * The moment a number of days ago, in the database's clock.
 *
 * @param days - How many days.
 * @returns The SQL for it.
 */
function daysAgo(days: number) {
  return sql`now() - make_interval(days => ${days})`;
}

/**
 * The statement that deletes one chunk of a table's expired rows. The IDs are
 * picked into an array first (an InitPlan, which runs once), never with
 * `id in (select ... limit)`: when the table's statistics say it is empty
 * (emptied, then refilled before the next analyze), Postgres plans that as a
 * nested loop that runs the limited subquery again for every row, which took
 * seconds instead of milliseconds for a full chunk.
 *
 * @param table - The table.
 * @param id - Its ID column.
 * @param expired - Which rows are past their time.
 * @returns The SQL for it.
 */
export function chunkDeleteStatement(table: PgTable, id: AnyPgColumn, expired: SQL | undefined) {
  return sql`delete from ${table} where ${id} = any(array(select ${id} from ${table} where ${expired} limit ${RETENTION_CHUNK_ROWS}))`;
}

/**
 * Deletes a table's rows that are past their time, a chunk at a time: one
 * chunk at least, so every table makes progress, and more until none are
 * left or the deadline has passed. The rest goes at the next run.
 *
 * @param db - Database client.
 * @param table - The table.
 * @param id - Its ID column.
 * @param expired - Which rows are past their time.
 * @param deadline - When to stop starting new chunks.
 * @returns How many rows were deleted.
 */
async function deleteInChunks(
  db: Database,
  table: PgTable,
  id: AnyPgColumn,
  expired: SQL | undefined,
  deadline: Date,
): Promise<number> {
  let deleted = 0;
  let more = true;
  while (more) {
    // One chunk at a time on purpose: each is a short statement of its own.
    // eslint-disable-next-line no-await-in-loop -- See above.
    const { rowCount } = await db.execute(chunkDeleteStatement(table, id, expired));
    deleted += rowCount ?? 0;
    more = rowCount === RETENTION_CHUNK_ROWS && Date.now() < deadline.getTime();
  }
  return deleted;
}

export default defineRecurringJob({
  name: 'retention',
  schedule: '15 3 * * *',
  /**
   * Deletes what's older than it may be kept, one table after another.
   *
   * @param ctx - Service context (only the database is used).
   * @param options - How to run.
   * @param options.deadline - When to stop starting new chunks.
   * @returns How many rows were deleted per kind.
   */
  run: async (ctx, { deadline }) => {
    /**
     * Deletes one table's expired rows.
     *
     * @param table - The table.
     * @param id - Its ID column.
     * @param expired - Which rows are past their time.
     * @returns How many were deleted.
     */
    const clean = (table: PgTable, id: AnyPgColumn, expired: SQL | undefined) =>
      deleteInChunks(ctx.db, table, id, expired, deadline);
    const auditEvents = await clean(
      auditEvent,
      auditEvent.id,
      lt(auditEvent.at, daysAgo(AUDIT_RETENTION_DAYS)),
    );
    const signInErrors = await clean(
      signInError,
      signInError.id,
      lt(signInError.createdAt, daysAgo(SIGN_IN_ERROR_RETENTION_DAYS)),
    );
    const appErrors = await clean(
      appError,
      appError.id,
      lt(appError.createdAt, daysAgo(APP_ERROR_RETENTION_DAYS)),
    );
    const jobRuns = await clean(
      jobRun,
      jobRun.id,
      lt(jobRun.startedAt, daysAgo(JOB_HISTORY_RETENTION_DAYS)),
    );
    // Waiting and running jobs have no `finished_at`; only what's over goes.
    const queuedJobs = await clean(
      queuedJob,
      queuedJob.id,
      and(
        ne(queuedJob.status, 'queued'),
        ne(queuedJob.status, 'running'),
        lt(queuedJob.finishedAt, daysAgo(JOB_HISTORY_RETENTION_DAYS)),
      ),
    );
    // A delivery is over within two days (its last attempt comes a day and a half after the first),
    // so whatever its status, one 30 days old is history.
    const webhookDeliveries = await clean(
      webhookDelivery,
      webhookDelivery.id,
      lt(webhookDelivery.createdAt, daysAgo(JOB_HISTORY_RETENTION_DAYS)),
    );
    const incomingMails = await clean(
      incomingMail,
      incomingMail.id,
      lt(incomingMail.createdAt, daysAgo(INCOMING_MAIL_RETENTION_DAYS)),
    );
    const mailAttempts = await clean(
      incomingMailAttempt,
      incomingMailAttempt.id,
      lt(incomingMailAttempt.lastAttemptAt, daysAgo(MAIL_ATTEMPT_RETENTION_DAYS)),
    );
    // Kept only for a change sent again soon after (decision 0082).
    const idempotencyKeys = await clean(
      apiIdempotency,
      apiIdempotency.id,
      lt(
        apiIdempotency.createdAt,
        sql`now() - make_interval(hours => ${IDEMPOTENCY_RETENTION_HOURS})`,
      ),
    );
    // An app's access tokens follow their connection and are never listed (decision 0086).
    const appTokens = await clean(
      apiToken,
      apiToken.id,
      and(isNotNull(apiToken.grantId), lt(apiToken.expiresAt, daysAgo(APP_TOKEN_RETENTION_DAYS))),
    );
    // Before the codes go: an unexchanged connection is known by its expired, unused code.
    const unexchangedConnections = await endUnexchangedConnections(ctx);
    const oauthCodes = await clean(
      oauthCode,
      oauthCode.id,
      lt(oauthCode.expiresAt, daysAgo(OAUTH_SECRET_RETENTION_DAYS)),
    );
    const refreshTokens = await clean(
      oauthRefreshToken,
      oauthRefreshToken.id,
      lt(oauthRefreshToken.expiresAt, daysAgo(OAUTH_SECRET_RETENTION_DAYS)),
    );
    return {
      summary: {
        auditEvents,
        signInErrors,
        appErrors,
        jobRuns,
        queuedJobs,
        webhookDeliveries,
        incomingMails,
        mailAttempts,
        idempotencyKeys,
        appTokens,
        oauthCodes,
        refreshTokens,
        unexchangedConnections,
      },
    };
  },
});
