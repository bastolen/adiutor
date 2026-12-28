/**
 * @file Database helpers for end-to-end tests that need to look at or change
 * the test database in the middle of a test: finding seeded rows, storing what
 * the app would (requests, invitations, links, audit events) without sending
 * anything, ageing or ending what a test needs to see end, and putting a
 * seeded account or setting back to its seeded state. Each opens its own
 * short connection to the test database (`withTestDatabase`). Resetting and
 * seeding the database is `seed.ts`.
 */
import { hashPassword, symmetricEncrypt } from 'better-auth/crypto';
import { and, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import type { AuditAction } from '../../src/lib/audit-actions';
import type { CompanyRole } from '../../src/lib/authz/roles';
import type { HexColour } from '../../src/lib/branding';
import { firstRow } from '../../src/lib/defined';
import { REFERENCE_ALPHABET } from '../../src/lib/error-reference';
import type { TimeRounding } from '../../src/lib/hours';
import { type Locale, LOCALES } from '../../src/lib/i18n/locales';
import type { DefaultTimeFormat } from '../../src/lib/i18n/time-formats';
import { HELD_MAIL_DAYS, heldMailPath, type LeftOutFiles } from '../../src/lib/incoming-mail';
import { INVITATION_VALID_DAYS } from '../../src/lib/invitation-lifetimes';
import type { ProjectLevel } from '../../src/lib/projects';
import type { RequestPriority, RequestStatus } from '../../src/lib/requests';
import { answerLinkPath, TAG_TONES } from '../../src/lib/requests';
import { EMAIL_LINK_MINUTES, EMAIL_LINK_PATH } from '../../src/lib/sign-in/email-link';
import type { OAuthProvider } from '../../src/lib/sign-in/oauth-providers';
import { REQUEST_LINK_DAYS } from '../../src/lib/sign-in/request-link';
import {
  emailLinkVerificationIdentifier,
  generateToken,
  hashToken,
} from '../../src/lib/sign-in/tokens';
import type { ForcedTheme } from '../../src/lib/theme';
import { readSettings, writeSettings } from '../../src/server/settings';
import { attachmentKey, previewKey, storageFor } from '../../src/server/storage';
import { storeAuthenticator } from '../../tests/auth/authenticator';
import getTestDatabaseUrl from '../../tests/database/database-url';
import storeRequests from '../../tests/database/store-requests';
import {
  ATTACHMENTS_DIR,
  COMPANY_SLUG,
  E2E_AUTH_SECRET,
  INVITE_LINK_LIFETIME_MS,
  REQUESTS_CLIENT,
} from './fixtures';
import { inOrder } from './sequence';

/** A Drizzle client on the test database. */
export type TestDatabase = NodePgDatabase<typeof schema>;

/**
 * Runs a function on the test database through its own short connection,
 * which is always closed afterwards. The URL is resolved when it's first
 * needed, so importing this file never reads `.env`.
 *
 * @param run - What to do with the database.
 * @returns What `run` returns.
 */
export async function withTestDatabase<T>(run: (db: TestDatabase) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: getTestDatabaseUrl() });
  await client.connect();
  try {
    return await run(drizzle(client, { schema }));
  } finally {
    await client.end();
  }
}

/**
 * Creates a company with no members, for a test that changes it without
 * affecting the seeded ones (e.g. its URL name).
 *
 * @param company - The company.
 * @param company.name - Its name.
 * @param company.slug - Its URL name.
 * @returns Its ID.
 */
export async function createCompany(company: { name: string; slug: string }): Promise<string> {
  return withTestDatabase(async (db) => {
    const created = firstRow(
      await db.insert(schema.company).values(company).returning({ id: schema.company.id }),
      'the new company',
    );
    return created.id;
  });
}

/**
 * Looks up a seeded company's ID by its URL name, for tests that open a
 * company page directly.
 *
 * @param slug - The company's URL name, e.g. `adiutor-tests-client`.
 * @returns The company's ID.
 */
export async function findCompanyId(slug: string): Promise<string> {
  return withTestDatabase(async (db) => {
    const [found] = await db
      .select({ id: schema.company.id })
      .from(schema.company)
      .where(eq(schema.company.slug, slug));
    if (!found) {
      throw new Error(`No company with URL name ${slug}`);
    }
    return found.id;
  });
}

/**
 * Looks up a user's ID by their email address on a connection that's already
 * open (a database or a transaction).
 *
 * @param db - The connection.
 * @param email - The user's email address.
 * @returns The user's ID.
 * @throws {Error} When there is no such user.
 */
export async function userIdOf(db: Pick<TestDatabase, 'select'>, email: string): Promise<string> {
  const [found] = await db
    .select({ id: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, email));
  if (!found) {
    throw new Error(`No user ${email}`);
  }
  return found.id;
}

/**
 * Looks up a request's ID by its number on a connection that's already open
 * (a database or a transaction).
 *
 * @param db - The connection.
 * @param number - The request's number.
 * @returns The request's ID.
 * @throws {Error} When there is no such request.
 */
export async function requestIdOf(
  db: Pick<TestDatabase, 'select'>,
  number: number,
): Promise<string> {
  const [found] = await db
    .select({ id: schema.request.id })
    .from(schema.request)
    .where(eq(schema.request.number, number));
  if (!found) {
    throw new Error(`No request ${number}`);
  }
  return found.id;
}

/**
 * Looks up a seeded user's ID by their email address, for tests that open a
 * user's page directly.
 *
 * @param email - The user's email address.
 * @returns The user's ID.
 */
export async function findUserId(email: string): Promise<string> {
  return withTestDatabase((db) => userIdOf(db, email));
}

/**
 * Stores an audit log entry by one seeded user about another in a company,
 * so the audit log and the user's page show the line that names who acted,
 * whom it was about and the company (each a link).
 *
 * @param event - The entry.
 * @param event.action - What happened.
 * @param event.actorEmail - Who did it.
 * @param event.targetEmail - Whom it was about.
 * @param event.companyId - Which company it was about.
 * @param event.details - What the entry's description reads from.
 * @param event.at - When it happened; now when left out.
 */
export async function storeAuditEvent({
  action,
  actorEmail,
  targetEmail,
  companyId,
  details,
  at = new Date(),
}: {
  action: AuditAction;
  actorEmail: string;
  targetEmail: string;
  companyId: string;
  details: Record<string, unknown>;
  at?: Date;
}): Promise<void> {
  await withTestDatabase(async (db) => {
    const actorUserId = await userIdOf(db, actorEmail);
    const targetUserId = await userIdOf(db, targetEmail);
    await db
      .insert(schema.auditEvent)
      .values({ action, actorUserId, targetUserId, companyId, details, at });
  });
}

/**
 * Draws half of an error reference: four characters of its alphabet.
 *
 * @returns The characters, e.g. `7KQ2`.
 */
function referenceHalf(): string {
  return Array.from(
    { length: 4 },
    () => REFERENCE_ALPHABET[Math.floor(Math.random() * REFERENCE_ALPHABET.length)],
  ).join('');
}

/**
 * Stores an error on the server under a reference of its own, as
 * `recordAppError` would, e.g. a failed query with its code and SQL.
 *
 * @param error - What it records.
 * @param error.message - Why it failed.
 * @param error.code - The SQL state, if any.
 * @param error.query - The SQL, if any.
 * @param error.stack - The stack's frames, if any.
 * @returns The reference, e.g. `7KQ2-M9XD`.
 */
export async function storeAppError({
  message,
  code = null,
  query = null,
  stack = null,
}: {
  message: string;
  code?: string | null;
  query?: string | null;
  stack?: string | null;
}): Promise<string> {
  const reference = `${referenceHalf()}-${referenceHalf()}`;
  await withTestDatabase(async (db) => {
    await db.insert(schema.appError).values({
      reference,
      source: 'server',
      routeType: 'render',
      routePath: '/(app)/tasks/page',
      path: '/tasks',
      name: 'Error',
      message,
      code,
      query,
      stack,
    });
  });
  return reference;
}

/**
 * Forgets what the rate limits counted for a user (their per-user limits,
 * such as wrong current passwords), so a test that runs into one on purpose
 * starts from none, also when it's retried: what an earlier try counted
 * would otherwise add up to the limit, and the retry would fail on "too many
 * attempts" instead of on what it checks.
 *
 * @param email - The user's email address.
 */
export async function forgetLimitsOf(email: string): Promise<void> {
  const userId = await findUserId(email);
  await withTestDatabase(async (db) => {
    await db
      .delete(schema.rateLimitBucket)
      .where(like(schema.rateLimitBucket.key, `%:user:${userId}`));
  });
}

/**
 * Turns emails about new requests off for a staff member, so a test that
 * turns them on starts from off, also when it's retried, and leaves the
 * other specs' staff member hearing of no new requests, also when it fails.
 *
 * @param email - The staff member's email address.
 */
export async function turnOffNewRequestEmails(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.user)
      .set({ newRequestEmails: false })
      .where(eq(schema.user.email, email));
  });
}

/**
 * Resumes a background job if a test left it paused, so a retried test starts
 * from a running job.
 *
 * @param name - The job's name.
 */
export async function resumeJob(name: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.jobState)
      .set({ pausedAt: null, pausedBy: null })
      .where(eq(schema.jobState.name, name));
  });
}

/**
 * Makes a recurring job due at the next tick, as if it last started two
 * minutes ago: a job that runs every minute may have run within this one.
 *
 * @param name - The job's name.
 */
export async function makeJobDue(name: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.jobState)
      .set({ lastStartedAt: new Date(Date.now() - 2 * 60_000) })
      .where(eq(schema.jobState.name, name));
  });
}

/** The reply address {@link setIncomingMail} saves. */
export const E2E_REPLY_ADDRESS = 'support@adiutor.test';

/**
 * Sets incoming mail up, as a staff Admin would in Settings, or turns it
 * off again. The test server reads the inbox folder (`INBOX_DIR`) instead of
 * the mailbox, so the password is never used; it isn't encrypted.
 *
 * @param on - Whether replies by email are read.
 */
export async function setIncomingMail(on: boolean): Promise<void> {
  await withTestDatabase(async (db) => {
    if (!on) {
      await db.delete(schema.setting).where(eq(schema.setting.key, 'email.imap'));
      return;
    }
    await db.transaction((tx) =>
      writeSettings(tx, {
        'email.imap': {
          host: 'imap.adiutor.test',
          port: 993,
          security: 'tls',
          username: 'replies@adiutor.test',
          password: 'not-encrypted',
          replyAddress: E2E_REPLY_ADDRESS,
        },
      }),
    );
  });
}

/**
 * Saves a provider's sign-in credentials, as a staff Admin would in Settings
 * once the provider accepted them (which no test asks it), or turns its
 * sign-in off again. The provider doesn't know them, so nobody can sign in
 * with it: its button and what Settings shows are all there is to test.
 *
 * @param provider - The provider.
 * @param clientId - Its client ID, or `null` to turn its sign-in off.
 */
export async function setSignInProvider(
  provider: OAuthProvider,
  clientId: string | null,
): Promise<void> {
  const key = `sign_in.${provider}` as const;
  const clientSecret = await symmetricEncrypt({ key: E2E_AUTH_SECRET, data: 'e2e-client-secret' });
  await withTestDatabase(async (db) => {
    if (clientId === null) {
      await db.delete(schema.setting).where(eq(schema.setting.key, key));
      return;
    }
    await db.transaction((tx) => writeSettings(tx, { [key]: { clientId, clientSecret } }));
  });
}

/**
 * Makes the last tick look two hours old, so the Jobs page and the dashboard
 * warn that background jobs aren't running, until the next tick.
 */
export async function makeTickLate(): Promise<void> {
  await withTestDatabase(async (db) => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    await db.transaction((tx) => writeSettings(tx, { 'jobs.last_tick': twoHoursAgo }));
  });
}

/**
 * Discards the failed queued jobs of a kind that an earlier attempt of a test
 * left behind, so a retried test starts without them.
 *
 * @param kind - The kind's name.
 */
export async function discardFailedQueuedJobs(kind: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.queuedJob)
      .set({ status: 'discarded', finishedAt: new Date() })
      .where(and(eq(schema.queuedJob.kind, kind), eq(schema.queuedJob.status, 'failed')));
  });
}

/**
 * Stores a `staff-admin-added` queued job that was given up after its last
 * attempt, for the Jobs page's Retry and Discard. It tells a Manager about a
 * new staff Admin, so when it's retried the job is skipped (the recipient
 * isn't a staff Admin) and never fails a later tick or sends an email.
 *
 * @param managerEmail - A Manager's email address.
 * @returns The job's ID.
 */
export async function storeFailedQueuedJob(managerEmail: string): Promise<string> {
  const managerId = await findUserId(managerEmail);
  return withTestDatabase(async (db) => {
    const stored = await db
      .insert(schema.queuedJob)
      .values({
        kind: 'staff-admin-added',
        payload: { recipientId: managerId, newAdminId: managerId, how: 'role', byUserId: null },
        status: 'failed',
        attempts: 5,
        finishedAt: new Date(),
      })
      .returning({ id: schema.queuedJob.id });
    return firstRow(stored, 'the failed queued job').id;
  });
}

/**
 * Adds an existing user to a company with a role, straight in the database,
 * for a test that needs another member (e.g. a second Admin, so the first one
 * may leave) without inviting them.
 *
 * @param companyId - The company.
 * @param email - The user's email address.
 * @param role - Their role there.
 */
export async function addMembership(
  companyId: string,
  email: string,
  role: CompanyRole,
): Promise<void> {
  const userId = await findUserId(email);
  await withTestDatabase(async (db) => {
    await db.insert(schema.membership).values({ companyId, userId, role });
  });
}

/**
 * Sets a member's role in a company straight in the database, for a test
 * that changes a role in the app to put it back whatever happens.
 *
 * @param companySlug - The URL name of the company.
 * @param email - The member's email address.
 * @param role - The role they get there.
 */
export async function setMembershipRole(
  companySlug: string,
  email: string,
  role: CompanyRole,
): Promise<void> {
  const [companyId, userId] = await Promise.all([findCompanyId(companySlug), findUserId(email)]);
  await withTestDatabase(async (db) => {
    await db
      .update(schema.membership)
      .set({ role })
      .where(and(eq(schema.membership.companyId, companyId), eq(schema.membership.userId, userId)));
  });
}

/**
 * Reads the time zone saved with an account (`user.time_zone`).
 *
 * @param email - The account's address.
 * @returns The zone, or `null` when none is saved.
 */
export async function savedTimeZoneOf(email: string): Promise<string | null> {
  return withTestDatabase(async (db) => {
    const found = firstRow(
      await db
        .select({ timeZone: schema.user.timeZone })
        .from(schema.user)
        .where(eq(schema.user.email, email)),
      'the account',
    );
    return found.timeZone;
  });
}

/**
 * Reads the time format saved with an account (`user.time_format`).
 *
 * @param email - The account's address.
 * @returns `12h` or `24h`, or `null` when they follow the default.
 */
export async function savedTimeFormatOf(email: string): Promise<string | null> {
  return withTestDatabase(async (db) => {
    const found = firstRow(
      await db
        .select({ timeFormat: schema.user.timeFormat })
        .from(schema.user)
        .where(eq(schema.user.email, email)),
      'the account',
    );
    return found.timeFormat;
  });
}

/**
 * Makes the MFA confirmation of every session of a user that many minutes
 * old (`session.mfa_verified_at`), as if they had signed in or confirmed
 * with their second step back then. Changing how they sign in needs one
 * from the last 15 minutes.
 *
 * @param email - The user's email address.
 * @param minutes - How many minutes ago the confirmation should be.
 * @throws {Error} When the user has no sessions, so the test would check nothing.
 */
export async function backdateMfaConfirmation(email: string, minutes: number): Promise<void> {
  await withTestDatabase(async (db) => {
    const updated = await db
      .update(schema.session)
      .set({ mfaVerifiedAt: new Date(Date.now() - minutes * 60_000) })
      .where(
        inArray(
          schema.session.userId,
          db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email)),
        ),
      )
      .returning({ id: schema.session.id });
    if (updated.length === 0) {
      throw new Error(`${email} has no sessions to backdate.`);
    }
  });
}

/**
 * Makes a staff member's sign-in as a user end in a few seconds
 * (`impersonation.expires_at`), instead of after `IMPERSONATION_MINUTES`, so
 * a test can see it end by itself. Pages rendered before still count down
 * from the old end: load the page again.
 *
 * @param staffEmail - The staff member's email address.
 * @param seconds - In how many seconds it should end.
 * @throws {Error} When the staff member isn't signed in as anyone, so the test would check nothing.
 */
export async function endSignInAsSoon(staffEmail: string, seconds: number): Promise<void> {
  await withTestDatabase(async (db) => {
    const updated = await db
      .update(schema.impersonation)
      .set({ expiresAt: sql`now() + make_interval(secs => ${seconds})` })
      .where(
        inArray(
          schema.impersonation.staffUserId,
          db
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(eq(schema.user.email, staffEmail)),
        ),
      )
      .returning({ id: schema.impersonation.id });
    if (updated.length === 0) {
      throw new Error(`${staffEmail} isn't signed in as anyone.`);
    }
  });
}

/**
 * Deletes the staff's settings and the mark that setup was done, as if they
 * were lost, so nothing counts as set up while the accounts still exist.
 */
export async function removeStaffSettings(): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .delete(schema.setting)
      .where(or(eq(schema.setting.key, 'setup.completed_at'), like(schema.setting.key, 'staff.%')));
  });
}

/**
 * Sets Adiutor's default language and the languages it offers directly, e.g.
 * to put them back after a test changed them in Settings.
 *
 * @param locale - The default language.
 * @param offered - The languages to offer; every language by default.
 */
export async function setDefaultLocale(
  locale: Locale,
  offered: Locale[] = [...LOCALES],
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) =>
      writeSettings(tx, { 'staff.default_locale': locale, 'staff.offered_locales': offered }),
    );
  });
}

/**
 * Turns logging time on or off directly, with its rounding (decision 0066):
 * on for a test that logs time, and off again after it, as on a fresh
 * install, so later specs don't show the Time card.
 *
 * @param enabled - Whether the staff log time on requests.
 * @param rounding - What the time is rounded up to, in minutes; to the minute when left out.
 */
export async function setLoggingTime(enabled: boolean, rounding: TimeRounding = 1): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) =>
      writeSettings(tx, { 'hours.enabled': enabled, 'hours.rounding': rounding }),
    );
  });
}

/**
 * Turns ratings of done requests on or off directly (decision 0079): on for
 * a test that rates, and off again after it, as on a fresh install, so later
 * specs don't show the Rating row.
 *
 * @param enabled - Whether companies rate done requests.
 */
export async function setRatings(enabled: boolean): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'ratings.enabled': enabled }));
  });
}

/**
 * Stores a rating of a done request directly (decision 0079), for a test
 * that reads it somewhere else than where it's given. The history isn't
 * written: the Details card and the report read the rating itself.
 *
 * @param number - The request's number.
 * @param email - Who rated it, at its company.
 * @param stars - Its stars, 1 to 5.
 * @param comment - Its comment; none when left out.
 */
export async function storeRating(
  number: number,
  email: string,
  stars: number,
  comment: string | null = null,
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.requestRating).values({
      requestId: await requestIdOf(db, number),
      stars,
      comment,
      ratedById: await userIdOf(db, email),
    });
  });
}

/**
 * Stores logged time directly, to the minute, for a test that reads it
 * somewhere else than where it's logged (decision 0066).
 *
 * @param number - The request's number.
 * @param email - Who worked it.
 * @param time - The time.
 * @param time.minutes - How long, in minutes.
 * @param time.day - The day it was worked, `YYYY-MM-DD`.
 * @param time.description - What was done.
 * @param time.counts - Whether it counts; it does unless said.
 * @param time.shown - Whether it's shown to the company although it doesn't count (decision 0069).
 */
export async function storeTime(
  number: number,
  email: string,
  {
    minutes,
    day,
    description,
    counts = true,
    shown = false,
  }: { minutes: number; day: string; description: string; counts?: boolean; shown?: boolean },
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.requestTime).values({
      requestId: await requestIdOf(db, number),
      userId: await userIdOf(db, email),
      workedOn: day,
      minutes,
      rounding: 1,
      roundedMinutes: minutes,
      counts,
      shown,
      description,
    });
  });
}

/**
 * Removes a company's copies of its data outright, after a test that made
 * one: at most three are made in a day.
 *
 * @param slug - The company's URL name.
 */
export async function removeCompanyCopies(slug: string): Promise<void> {
  const companyId = await findCompanyId(slug);
  await withTestDatabase(async (db) => {
    await db.delete(schema.companyCopy).where(eq(schema.companyCopy.companyId, companyId));
  });
}

/**
 * Stores a bundle of reserved hours of a company directly, with its first
 * version, for a test that reads its Hours tab (decision 0068);
 * {@link removeBundles} takes them away again.
 *
 * @param slug - The company's URL name.
 * @param bundle - The bundle.
 * @param bundle.minutes - The time reserved, in minutes.
 * @param bundle.startsOn - Its first day, `YYYY-MM-DD`.
 * @param bundle.reference - Its reference, or none.
 */
export async function storeBundle(
  slug: string,
  {
    minutes,
    startsOn,
    reference = null,
  }: { minutes: number; startsOn: string; reference?: string | null },
): Promise<void> {
  const companyId = await findCompanyId(slug);
  await withTestDatabase(async (db) => {
    const bundle = firstRow(
      await db
        .insert(schema.hoursBundle)
        .values({ companyId, minutes, startsOn, reference })
        .returning({ id: schema.hoursBundle.id }),
      'the bundle',
    );
    await db.insert(schema.hoursBundleVersion).values({
      bundleId: bundle.id,
      version: 1,
      change: 'added',
      minutes,
      startsOn,
      reference,
    });
  });
}

/**
 * Removes a company's bundles of reserved hours outright, with their
 * versions, after a test that stored or added them.
 *
 * @param slug - The company's URL name.
 */
export async function removeBundles(slug: string): Promise<void> {
  const companyId = await findCompanyId(slug);
  await withTestDatabase(async (db) => {
    await db.delete(schema.hoursBundle).where(eq(schema.hoursBundle.companyId, companyId));
  });
}

/**
 * Sets Adiutor's default time zone directly, e.g. to put it back after a test
 * changed it in Settings.
 *
 * @param timeZone - The zone, e.g. `UTC`.
 */
export async function setDefaultTimeZone(timeZone: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'staff.default_time_zone': timeZone }));
  });
}

/**
 * Sets the default time format directly, e.g. to put it back after a test
 * changed it in Settings.
 *
 * @param timeFormat - The format; `24h` is the default until it's changed.
 */
export async function setDefaultTimeFormat(timeFormat: DefaultTimeFormat): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'staff.default_time_format': timeFormat }));
  });
}

/**
 * Reads Adiutor's default time zone.
 *
 * @returns The zone in its setting (UTC while it has none).
 */
export async function defaultTimeZoneNow(): Promise<string> {
  return withTestDatabase(async (db) => {
    const settings = await readSettings(db, ['staff.default_time_zone']);
    return settings['staff.default_time_zone'];
  });
}

/**
 * Sets the prefix request numbers are shown with directly, for tests about
 * the numbers (the field in Settings is tested in `settings.spec.ts`), and
 * to put it back afterwards.
 *
 * @param prefix - The prefix, e.g. "AD".
 */
export async function setRequestPrefix(prefix: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'requests.prefix': prefix }));
  });
}

/** The attachment settings as their rows hold them, to put back after a test changes them. */
export type AttachmentSettingRows = { key: string; value: unknown }[];

/**
 * Reads the attachment settings' rows (`attachments.*`), for a test that
 * changes them on the Requests tab to put them back afterwards.
 *
 * @returns The rows, whatever they hold.
 */
export async function attachmentSettingRows(): Promise<AttachmentSettingRows> {
  return withTestDatabase((db) =>
    db
      .select({ key: schema.setting.key, value: schema.setting.value })
      .from(schema.setting)
      .where(like(schema.setting.key, 'attachments.%')),
  );
}

/**
 * Puts the attachment settings back as {@link attachmentSettingRows} read
 * them: the rows there were, and none of the others.
 *
 * @param rows - The rows to put back.
 */
export async function restoreAttachmentSettings(rows: AttachmentSettingRows): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction(async (tx) => {
      await tx.delete(schema.setting).where(like(schema.setting.key, 'attachments.%'));
      if (rows.length > 0) {
        await tx.insert(schema.setting).values(rows);
      }
    });
  });
}

/**
 * Reads the mail server saved on the General tab of Settings (`email.smtp`),
 * for a test that changes it to put back.
 *
 * @returns Its row, or `null` while none is saved.
 */
export async function smtpSettingRow(): Promise<{ key: string; value: unknown } | null> {
  const [row] = await withTestDatabase((db) =>
    db
      .select({ key: schema.setting.key, value: schema.setting.value })
      .from(schema.setting)
      .where(eq(schema.setting.key, 'email.smtp')),
  );
  return row ?? null;
}

/**
 * Puts the saved mail server back as {@link smtpSettingRow} read it: its row,
 * or none.
 *
 * @param row - The row to put back, or `null` for none.
 */
export async function restoreSmtpSetting(
  row: { key: string; value: unknown } | null,
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction(async (tx) => {
      await tx.delete(schema.setting).where(eq(schema.setting.key, 'email.smtp'));
      if (row) {
        await tx.insert(schema.setting).values(row);
      }
    });
  });
}

/**
 * Brings back the dashboard's MFA recommendation for a user, as if they had
 * never dismissed it, so a test that dismisses it can run again.
 *
 * @param email - The user's address.
 */
export async function clearMfaRecommendationDismissal(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.user)
      .set({ mfaRecommendationDismissedAt: null })
      .where(eq(schema.user.email, email));
  });
}

/**
 * Turns two-step verification off for a seeded account, as before a test
 * turned it on: no email codes or authenticator (`two_factor` rows), no
 * device it trusts, and none of its per-user limits counted. A test that
 * turns it on calls this first, so a retry starts where the first attempt
 * did.
 *
 * @param email - The user's address.
 */
export async function resetMfaOf(email: string): Promise<void> {
  const userId = await findUserId(email);
  await withTestDatabase(async (db) => {
    await db.update(schema.user).set({ twoFactorEnabled: false }).where(eq(schema.user.id, userId));
    await db.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
    await db
      .delete(schema.verification)
      .where(
        and(
          like(schema.verification.identifier, 'trust-device-%'),
          eq(schema.verification.value, userId),
        ),
      );
  });
  await forgetLimitsOf(email);
}

/**
 * Gives a seeded account its authenticator app back, as the seed set it up
 * (two-step verification on, the secret, no backup codes left), whatever a
 * test did to it, so a test that resets or replaces it can run again.
 *
 * @param person - The account.
 * @param person.email - Its address.
 * @param person.totpSecret - Its raw authenticator secret.
 */
export async function restoreAuthenticatorOf(person: {
  email: string;
  totpSecret: string;
}): Promise<void> {
  await resetMfaOf(person.email);
  const userId = await findUserId(person.email);
  await withTestDatabase((db) =>
    storeAuthenticator(db, userId, person.totpSecret, E2E_AUTH_SECRET),
  );
}

/**
 * Removes the passkeys of an account, so a test that adds one starts from an
 * account without any, also when it's retried or repeated.
 *
 * @param email - The account's address.
 */
export async function removePasskeysOf(email: string): Promise<void> {
  const userId = await findUserId(email);
  await withTestDatabase(async (db) => {
    await db.delete(schema.passkey).where(eq(schema.passkey.userId, userId));
  });
}

/**
 * Marks an account's email address as not verified, as the seed leaves
 * `UNVERIFIED_USER`, so a test that verifies it can run again.
 *
 * @param email - The account's address.
 */
export async function markEmailUnverified(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.update(schema.user).set({ emailVerified: false }).where(eq(schema.user.email, email));
  });
}

/**
 * Sets which picture an account shows (`user.avatar_source`): `null` for none
 * chosen yet, which shows the picture of the account connected first. The
 * seed gives the Support member initials, so no page fetches their Google
 * picture; the tests about pictures choose `null` and put initials back.
 *
 * @param email - The account's address.
 * @param source - What they chose.
 */
export async function choosePictureOf(
  email: string,
  source: 'initials' | 'github' | 'google' | null,
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.update(schema.user).set({ avatarSource: source }).where(eq(schema.user.email, email));
  });
}

/**
 * Lets staff sign in as an account again (the setting is on unless the user
 * turns it off), for a test that turns it off.
 *
 * @param email - The account's address.
 */
export async function allowStaffSignInOf(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.user)
      .set({ allowStaffSignIn: true })
      .where(eq(schema.user.email, email));
  });
}

/**
 * Sets the name Adiutor shows users directly, e.g. to put it back after a
 * test changed it in Settings.
 *
 * @param name - The name.
 */
export async function setStaffName(name: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'staff.name': name }));
  });
}

/**
 * Sets the brand colours directly, e.g. to put Adiutor's own back after a
 * test chose some in Settings.
 *
 * @param colours - Each colour as `#rrggbb`; left out (or `null`) for the theme's own.
 * @param colours.accent - The accent.
 * @param colours.accentDark - The accent in dark mode.
 * @param colours.tint - The tint.
 */
export async function setBrandColours(
  colours: {
    accent?: HexColour | null;
    accentDark?: HexColour | null;
    tint?: HexColour | null;
  } = {},
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) =>
      writeSettings(tx, {
        'brand.accent': colours.accent ?? null,
        'brand.accent_dark': colours.accentDark ?? null,
        'brand.tint': colours.tint ?? null,
      }),
    );
  });
}

/**
 * Keeps every page in one mode, or lets each person choose again, straight in
 * the database: a test that keeps one mode puts both back with no argument,
 * or every later light and dark run would see the one mode.
 *
 * @param theme - The mode to keep every page in; none for both.
 */
export async function setForcedTheme(theme: ForcedTheme | null = null): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'brand.forced_theme': theme }));
  });
}

/**
 * Removes the logo and the own browser tab icon straight from the database,
 * so a test that uploads them leaves Adiutor's logo and icon for the next.
 */
export async function removeBrandImages(): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.delete(schema.brandImage);
  });
}

/**
 * Reactivates an account straight in the database: the other way round of
 * {@link deactivateAccount}, to put a deactivated account back.
 *
 * @param email - The account's address.
 */
export async function reactivateAccount(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.update(schema.user).set({ deactivatedAt: null }).where(eq(schema.user.email, email));
  });
}

/**
 * Deactivates an account straight in the database, keeping its roles, as a
 * deactivation does: for a test that reactivates it, so a retry starts where
 * the first attempt did. The account must have no sessions (deactivating
 * ends them; this doesn't).
 *
 * @param email - The account's address.
 */
export async function deactivateAccount(email: string): Promise<void> {
  const userId = await findUserId(email);
  await withTestDatabase(async (db) => {
    await db
      .update(schema.user)
      .set({ deactivatedAt: new Date() })
      .where(eq(schema.user.id, userId));
  });
}

/**
 * Stores a sign-in link for a user the way Better Auth's magic-link plugin
 * does, as if they had asked for one, without sending an email (so tests
 * don't run into the limit on emails per address).
 *
 * @param email - The address the link is for.
 * @returns The path of the page the email would link to, returning to the dashboard.
 */
export async function storeSignInLink(email: string): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    await db.insert(schema.verification).values({
      identifier: emailLinkVerificationIdentifier(token),
      value: JSON.stringify({ type: 'magic-link', email }),
      expiresAt: new Date(Date.now() + EMAIL_LINK_MINUTES * 60_000),
    });
  });
  return `${EMAIL_LINK_PATH}?${new URLSearchParams({ token, callbackURL: '/dashboard' })}`;
}

/**
 * Stores an email's answer link the way the email's job does (only the
 * token's hash), for a request that waits for approval: it gives the request
 * the status entry that proposed the solution and makes the link for a
 * member of its company. For tests that open the link's page.
 *
 * @param link - The link.
 * @param link.requestNumber - A request stored with the status `proposed`.
 * @param link.email - The member the link answers for.
 * @returns The path of the link's page (`/answer/<token>`).
 */
export async function storeAnswerLink({
  requestNumber,
  email,
}: {
  requestNumber: number;
  email: string;
}): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    const stored = { id: await requestIdOf(db, requestNumber) };
    const member = { id: await userIdOf(db, email) };
    const proposal = firstRow(
      await db
        .insert(schema.requestEntry)
        .values({
          requestId: stored.id,
          kind: 'status',
          authorSide: 'staff',
          fromValue: 'in_progress',
          toValue: 'proposed',
        })
        .returning({ id: schema.requestEntry.id }),
      'the proposal',
    );
    await db.insert(schema.requestAnswerLink).values({
      requestId: stored.id,
      userId: member.id,
      proposalEntryId: proposal.id,
      tokenHash: hashToken(token),
      // Answer links last as long as the links of emails about a request.
      expiresAt: new Date(Date.now() + REQUEST_LINK_DAYS * 86_400_000),
    });
  });
  return answerLinkPath(token);
}

/**
 * Stores a mail held until its person confirms it (decision 0075) the way
 * the `incoming-mail` job and the email that asks them do (only the link's
 * token's hash, for 7 days), without a mail or an email, for tests that open
 * the link's page: as a new request, or, given a request, as a reply to it.
 * Its files are rows only: the page names them without reading them, so the
 * mail isn't for raising or adding.
 *
 * @param held - The mail.
 * @param held.email - Whose mail it is: an Admin or Client of an active company.
 * @param held.title - The title it would be raised with.
 * @param held.body - Its text, as Markdown that shows it as it was written.
 * @param held.files - The files kept with it, by name and size.
 * @param held.leftOut - Its files left out when it came.
 * @param held.requestNumber - The request it's a reply to, one its person may reply to; a new
 *   request when left out.
 * @returns The path of the link's page (`/mail/<token>`).
 */
export async function storeHeldMail({
  email,
  title,
  body,
  files = [],
  leftOut = null,
  requestNumber = null,
}: {
  email: string;
  title: string;
  body: string;
  files?: readonly { name: string; size: number }[];
  leftOut?: LeftOutFiles | null;
  requestNumber?: number | null;
}): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    const person = { id: await userIdOf(db, email) };
    const requestId = requestNumber === null ? null : await requestIdOf(db, requestNumber);
    const held = firstRow(
      await db
        .insert(schema.heldMail)
        .values({
          userId: person.id,
          kind: requestId === null ? 'request' : 'reply',
          requestId,
          title,
          body,
          leftOut,
          tokenHash: hashToken(token),
          heldAt: new Date(),
          expiresAt: new Date(Date.now() + HELD_MAIL_DAYS * 86_400_000),
        })
        .returning({ id: schema.heldMail.id }),
      'the held mail',
    );
    if (files.length > 0) {
      await db
        .insert(schema.heldMailFile)
        .values(files.map((file, position) => ({ heldMailId: held.id, ...file, position })));
    }
  });
  return heldMailPath(token);
}

/**
 * Stores the link in an email about a request the way the job that sends
 * the email does (only the token's hash, for 14 days), without sending an
 * email, for tests that open it (decision 0036).
 *
 * @param email - The address of the person it signs in.
 * @param number - The number of the request it opens.
 * @param options - Options.
 * @param options.ended - Store it as ended already, as signing out everywhere leaves it.
 * @returns The link's token (`requestLinkPath` builds the link, `requestLinkPagePath` its
 *   confirmation page).
 */
export async function storeRequestLink(
  email: string,
  number: number,
  { ended = false } = {},
): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    const person = { id: await userIdOf(db, email) };
    const stored = { id: await requestIdOf(db, number) };
    await db.insert(schema.requestSignInLink).values({
      userId: person.id,
      requestId: stored.id,
      tokenHash: hashToken(token),
      expiresAt: ended ? sql`now()` : sql`now() + make_interval(days => ${REQUEST_LINK_DAYS})`,
    });
  });
  return token;
}

/**
 * Stores an open invitation to a company the way the app does (only the
 * token's hash), without sending an email, for tests that open the
 * invitation page. Opening it doesn't use it up. Like inviting an address
 * again in the app, it replaces that address's open invitation, so a test
 * that runs again (a retry) still gets one.
 *
 * @param invitation - The invitation.
 * @param invitation.companyId - The company to join.
 * @param invitation.email - The invited address (lower-case).
 * @param invitation.role - The company role it gives.
 * @returns The path of the invitation page.
 */
export async function storeInvitation({
  companyId,
  email,
  role,
}: {
  companyId: string;
  email: string;
  role: CompanyRole;
}): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    await db
      .update(schema.invitation)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(schema.invitation.companyId, companyId),
          eq(schema.invitation.email, email),
          isNull(schema.invitation.acceptedAt),
          isNull(schema.invitation.revokedAt),
        ),
      );
    await db.insert(schema.invitation).values({
      companyId,
      email,
      role,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITATION_VALID_DAYS * 24 * 60 * 60_000),
    });
  });
  return `/invite/${token}`;
}

/**
 * Stores an unused invite link to a company the way the app does (only the
 * token's hash), for tests that open the link's page. Opening it doesn't use
 * it up.
 *
 * @param link - The link.
 * @param link.companyId - The company to join.
 * @param link.role - The company role it gives.
 * @returns The path of the invite link's page.
 */
export async function storeInviteLink({
  companyId,
  role,
}: {
  companyId: string;
  role: CompanyRole;
}): Promise<string> {
  const token = generateToken();
  await withTestDatabase(async (db) => {
    await db.insert(schema.inviteLink).values({
      companyId,
      role,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_LINK_LIFETIME_MS),
    });
  });
  return `/join/${token}`;
}

/**
 * Makes a sign-in link from {@link storeSignInLink} unusable, as if it had
 * expired or been used in another browser.
 *
 * @param link - The link.
 */
export async function useUpSignInLink(link: string): Promise<void> {
  const token = new URL(link, 'https://adiutor.invalid').searchParams.get('token') ?? '';
  await withTestDatabase(async (db) => {
    await db
      .delete(schema.verification)
      .where(eq(schema.verification.identifier, emailLinkVerificationIdentifier(token)));
  });
}

/**
 * Checks whether the session a browser's session cookie names still exists.
 *
 * @param cookieValue - The cookie's value as the browser keeps it:
 *   URL-encoded `<token>.<signature>`.
 * @returns Whether its session is still stored.
 */
export async function sessionOfCookieExists(cookieValue: string): Promise<boolean> {
  const signed = decodeURIComponent(cookieValue);
  const token = signed.slice(0, signed.lastIndexOf('.'));
  return withTestDatabase(async (db) => {
    const found = await db
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(eq(schema.session.token, token));
    return found.length > 0;
  });
}

/**
 * Looks up a sign-in error by the reference the error page showed, as an
 * admin would.
 *
 * @param reference - The reference, e.g. `7KQ2-M9XD`.
 * @returns Its code and description, or `null` when it wasn't stored.
 */
export async function findSignInError(
  reference: string,
): Promise<{ code: string; description: string | null } | null> {
  return withTestDatabase(async (db) => {
    const [found] = await db
      .select({ code: schema.signInError.code, description: schema.signInError.description })
      .from(schema.signInError)
      .where(eq(schema.signInError.reference, reference));
    return found ?? null;
  });
}

/**
 * Stores a request raised by someone at a company, without going through the
 * app: a request of the test's own, since no test changes the seeded ones.
 * It gets the next number, so requests raised afterwards continue from it.
 *
 * @param request - The request.
 * @param request.companySlug - The URL name of the company it's in.
 * @param request.raisedBy - The email address of the member who raised it.
 * @param request.title - Its title.
 * @param request.description - What's asked; a short text when left out.
 * @param request.type - Its type; a bug when left out.
 * @param request.priority - Its priority; normal when left out.
 * @param request.status - Its status; open when left out.
 * @param request.at - When it was raised; now when left out. With earlier replies, it was
 *   raised a minute before the first of them instead, and the last is a minute before `at`.
 * @param request.earlierReplies - How many replies its raiser wrote before `at`, a minute apart,
 *   for a conversation long enough to scroll; none when left out.
 * @returns The request's number.
 */
export async function storeRequest({
  companySlug,
  raisedBy,
  title,
  description = 'A request stored for a test.',
  type = 'bug',
  priority = 'normal',
  status = 'open',
  at = new Date(),
  earlierReplies = 0,
}: {
  companySlug: string;
  raisedBy: string;
  title: string;
  description?: string;
  type?: string;
  priority?: RequestPriority;
  status?: RequestStatus;
  at?: Date;
  earlierReplies?: number;
}): Promise<number> {
  return withTestDatabase(async (db) => {
    const company = firstRow(
      await db
        .select({ id: schema.company.id })
        .from(schema.company)
        .where(eq(schema.company.slug, companySlug)),
      'the company',
    );
    const author = { id: await userIdOf(db, raisedBy) };
    const counter = await readSettings(db, ['requests.last_number']);
    const numbers = await storeRequests(
      db,
      [
        {
          companyId: company.id,
          title,
          description,
          type,
          priority,
          status,
          raisedBy: { id: author.id, side: 'company' },
          // Raised at `at`; with earlier replies, a minute before the first, so anything added now
          // comes last.
          at: earlierReplies > 0 ? new Date(at.getTime() - (earlierReplies + 1) * 60_000) : at,
          entries: Array.from({ length: earlierReplies }, (_, index) => ({
            by: { id: author.id, side: 'company' as const },
            at: new Date(at.getTime() - (earlierReplies - index) * 60_000),
            reply: `Earlier reply ${index + 1}, to make the conversation long.`,
          })),
        },
      ],
      counter['requests.last_number'] + 1,
    );
    return firstRow(numbers, 'the new request number');
  });
}

/**
 * Stores a request of the test's own in the seeded company, raised by
 * {@link REQUESTS_CLIENT} unless someone else is named: {@link storeRequest}
 * with that company and member as its defaults.
 *
 * @param request - The request, see {@link storeRequest}.
 * @returns The request's number.
 */
export async function storeOwnRequest(
  request: Omit<Parameters<typeof storeRequest>[0], 'companySlug' | 'raisedBy'> &
    Partial<Pick<Parameters<typeof storeRequest>[0], 'companySlug' | 'raisedBy'>>,
): Promise<number> {
  return storeRequest({ companySlug: COMPANY_SLUG, raisedBy: REQUESTS_CLIENT.email, ...request });
}

/**
 * Assigns a test's own request to staff members directly, for a test about
 * what's shown of the requests assigned to them rather than about assigning:
 * no history.
 *
 * @param number - The request's number.
 * @param emails - The staff members' email addresses.
 */
export async function storeRequestAssignees(
  number: number,
  emails: readonly string[],
): Promise<void> {
  const userIds = await Promise.all(emails.map(findUserId));
  await withTestDatabase(async (db) => {
    const { id } = firstRow(
      await db
        .select({ id: schema.request.id })
        .from(schema.request)
        .where(eq(schema.request.number, number)),
      'the request',
    );
    await db
      .insert(schema.requestParticipant)
      .values(userIds.map((userId) => ({ requestId: id, userId, role: 'assignee' as const })));
  });
}

/**
 * Changes a test's own request's status without going through the app, as a
 * colleague would have meanwhile: for the test of a board that's out of date.
 * Nothing else about the request changes, and its history doesn't say so.
 *
 * @param number - The request's number.
 * @param status - Its new status.
 */
export async function setStoredRequestStatus(number: number, status: RequestStatus): Promise<void> {
  await withTestDatabase(async (db) => {
    // A request that's no longer cancelled is no longer merged either.
    await db
      .update(schema.request)
      .set({ status, ...(status === 'cancelled' ? {} : { mergedIntoId: null }) })
      .where(eq(schema.request.number, number));
  });
}

/** One entry {@link storeEntries} adds to a request's history. */
type StoredEntry = {
  /** The email address of who wrote or changed it. */
  by: string;
  /** The side they act as. */
  side: 'company' | 'staff';
} & (
  | {
      /** A reply, or an internal note (staff). */
      kind: 'comment' | 'note';
      /** Its text. */
      text: string;
    }
  | {
      /** A change of the status. */
      kind: 'status';
      /** What it was. */
      from: RequestStatus;
      /** What it became. */
      to: RequestStatus;
    }
);

/**
 * Adds entries to a test's own request without going through the app:
 * replies, internal notes and status changes, in the order given (entries
 * are read in ID order). The request itself isn't changed, so its status
 * stays as it was stored.
 *
 * @param number - The request's number.
 * @param entries - The entries, oldest first.
 */
export async function storeEntries(number: number, entries: readonly StoredEntry[]): Promise<void> {
  await withTestDatabase(async (db) => {
    const found = { id: await requestIdOf(db, number) };
    // One after another: IDs are time-ordered, and a request's entries are read in ID order.
    await inOrder(entries, async (entry) => {
      const author = { id: await userIdOf(db, entry.by) };
      await db.insert(schema.requestEntry).values({
        requestId: found.id,
        authorId: author.id,
        authorSide: entry.side,
        kind: entry.kind,
        ...(entry.kind === 'status'
          ? { fromValue: entry.from, toValue: entry.to }
          : { body: entry.text }),
      });
    });
  });
}

/**
 * Merges a test's own request into another without going through the app,
 * as a staff member would have (decision 0077): the duplicate is cancelled
 * and points to the original, and each gets its line in the history and the
 * status change. Nobody is subscribed or told.
 *
 * @param duplicate - The duplicate's number.
 * @param original - The original's number.
 * @param by - The email address of the staff member who merged them.
 */
export async function storeMerge(duplicate: number, original: number, by: string): Promise<void> {
  await withTestDatabase(async (db) => {
    const duplicateId = await requestIdOf(db, duplicate);
    const originalId = await requestIdOf(db, original);
    const authorId = await userIdOf(db, by);
    const [found] = await db
      .select({ status: schema.request.status })
      .from(schema.request)
      .where(eq(schema.request.id, duplicateId));
    const entry = { authorId, authorSide: 'staff' as const };
    // One after another: a request's entries are read in ID order.
    await db.insert(schema.requestEntry).values({
      ...entry,
      requestId: duplicateId,
      kind: 'status',
      fromValue: found?.status ?? 'open',
      toValue: 'cancelled',
    });
    await db.insert(schema.requestEntry).values({
      ...entry,
      requestId: duplicateId,
      kind: 'merge',
      relatedRequestId: originalId,
      toValue: 'into',
    });
    await db.insert(schema.requestEntry).values({
      ...entry,
      requestId: originalId,
      kind: 'merge',
      relatedRequestId: duplicateId,
      toValue: 'from',
    });
    await db
      .update(schema.request)
      .set({ status: 'cancelled', mergedIntoId: originalId })
      .where(eq(schema.request.id, duplicateId));
  });
}

/**
 * Finds an entry of a test's own request by its text, for a test that links
 * to it the way an email does (`?entry=<ID>#entry-<ID>`).
 *
 * @param number - The request's number.
 * @param text - The entry's whole text.
 * @returns The entry's ID.
 */
export async function findEntryId(number: number, text: string): Promise<string> {
  return withTestDatabase(
    async (db) =>
      firstRow(
        await db
          .select({ id: schema.requestEntry.id })
          .from(schema.requestEntry)
          .innerJoin(schema.request, eq(schema.requestEntry.requestId, schema.request.id))
          .where(and(eq(schema.request.number, number), eq(schema.requestEntry.body, text))),
        'the entry',
      ).id,
  );
}

/**
 * Forgets how a user reads a request's activity, so a test starts from
 * everything, oldest first, also when it runs again.
 *
 * @param email - The user's email address.
 */
export async function resetActivityView(email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.user)
      .set({ activityOrder: null, activityGroups: null })
      .where(eq(schema.user.email, email));
  });
}

/**
 * Attaches a file to a test's own request directly, row and file, as a sent
 * upload: to its description, or to one of its entries (a reply or a note),
 * found by its text. The file goes to the test server's storage folder.
 *
 * @param number - The request's number.
 * @param file - The file.
 * @param file.name - Its name.
 * @param file.contentType - Its type, from the allow-list.
 * @param file.bytes - Its bytes.
 * @param file.entryText - The whole text of the entry it's attached to; the description without one.
 * @param file.preview - Its preview, as WebP, when it has one.
 * @returns The attachment's ID.
 */
export async function storeAttachment(
  number: number,
  file: {
    name: string;
    contentType: string;
    bytes: Uint8Array<ArrayBuffer>;
    entryText?: string;
    preview?: Uint8Array<ArrayBuffer>;
  },
): Promise<string> {
  const entryId = file.entryText === undefined ? null : await findEntryId(number, file.entryText);
  const id = await withTestDatabase(
    async (db) =>
      firstRow(
        await db
          .insert(schema.requestAttachment)
          .values({
            requestId: await requestIdOf(db, number),
            entryId,
            name: file.name,
            contentType: file.contentType,
            size: file.bytes.byteLength,
            uploadedAt: new Date(),
            preview: file.preview ? 'drawn' : null,
          })
          .returning({ id: schema.requestAttachment.id }),
        'the attachment',
      ).id,
  );
  const storage = storageFor({ driver: 'local', dir: ATTACHMENTS_DIR });
  await storage.put(attachmentKey(id), file.bytes, file.contentType);
  if (file.preview) {
    await storage.put(previewKey(id), file.preview, 'image/webp');
  }
  return id;
}

/**
 * Removes the webhooks a spec added, by name, so later specs' request changes
 * queue no deliveries to a receiver that's gone.
 *
 * @param names - The webhooks' names.
 */
export async function removeWebhooks(names: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.delete(schema.webhook).where(inArray(schema.webhook.name, [...names]));
  });
}

/**
 * Stores a webhook that's off, sealed as the app seals its address and
 * secret (with the test server's auth secret), with two tests among its
 * deliveries (one delivered, one that failed), for a test that only looks
 * at its page: off, so no request change sends it anything.
 *
 * @param name - Its name, unique to the test.
 * @returns Its ID.
 */
export async function storeWebhookToLookAt(name: string): Promise<string> {
  /**
   * Seals a value as the app does, with the test server's auth secret.
   *
   * @param data - The value.
   * @returns It, sealed.
   */
  const seal = (data: string) => symmetricEncrypt({ key: E2E_AUTH_SECRET, data });
  return withTestDatabase(async (db) => {
    const stored = firstRow(
      await db
        .insert(schema.webhook)
        .values({
          name,
          urlSealed: await seal('https://hooks.adiutor.test/in'),
          urlHost: 'hooks.adiutor.test',
          format: 'json',
          events: ['raised', 'reply', 'status'],
          secretSealed: await seal(`whsec_${Buffer.alloc(32, 9).toString('base64')}`),
          turnedOffAt: new Date(),
          turnedOffReason: 'failing',
          failingSince: new Date(Date.now() - 3 * 24 * 60 * 60_000),
        })
        .returning({ id: schema.webhook.id }),
      'the stored webhook',
    );
    await db.insert(schema.webhookDelivery).values([
      { webhookId: stored.id, test: true, status: 'delivered', attempts: 1, lastStatus: 200 },
      { webhookId: stored.id, test: true, status: 'failed', attempts: 1, lastError: 'timeout' },
    ]);
    return stored.id;
  });
}

/**
 * Stores a tag in every tone, named `<prefix> <tone>`, for a test that looks
 * at them; {@link removeTags} takes them away again.
 *
 * @param prefix - What their names start with, unique to the test.
 * @returns Their keys.
 */
export async function storeTags(prefix: string): Promise<string[]> {
  const key = prefix.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return withTestDatabase(async (db) => {
    const stored = await db
      .insert(schema.tag)
      .values(TAG_TONES.map((tone) => ({ key: `${key}_${tone}`, name: `${prefix} ${tone}`, tone })))
      .returning({ key: schema.tag.key });
    return stored.map((tag) => tag.key);
  });
}

/**
 * Puts tags on a test's own request without going through the app, and
 * without history entries.
 *
 * @param number - The request's number.
 * @param keys - The tags' keys.
 */
export async function tagStoredRequest(number: number, keys: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    const [found] = await db
      .select({ id: schema.request.id })
      .from(schema.request)
      .where(eq(schema.request.number, number));
    const tags = await db
      .select({ id: schema.tag.id })
      .from(schema.tag)
      .where(inArray(schema.tag.key, [...keys]));
    if (!found || tags.length !== keys.length) {
      throw new Error(`Request ${number} or one of its tags isn't stored.`);
    }
    await db
      .insert(schema.requestTag)
      .values(tags.map((tag) => ({ requestId: found.id, tagId: tag.id })));
  });
}

/**
 * Removes tags a test stored or added.
 *
 * @param keys - The tags' keys.
 */
export async function removeTags(keys: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.delete(schema.tag).where(inArray(schema.tag.key, [...keys]));
  });
}

/**
 * Stores two custom fields for a test that looks at them: a choice field
 * the company fills in, `<prefix> choice`, with the options Production and
 * Staging (archived), and a long text the staff fill in, `<prefix> notes`,
 * shown in the Fields card. With `everyKind`, also one of every other
 * kind the company fills in: `<prefix> version` (short text), `<prefix>
 * seats` (number), `<prefix> due` (date), `<prefix> urgent` (yes or no) and
 * `<prefix> systems` (several choices: Website and API).
 * {@link removeFields} takes them away again.
 *
 * @param prefix - What their names start with, unique to the test.
 * @param options - Options.
 * @param options.everyKind - Whether to store a field of every kind.
 * @returns Their keys, the choice and the notes first.
 */
export async function storeFields(prefix: string, { everyKind = false } = {}): Promise<string[]> {
  const key = prefix.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return withTestDatabase(async (db) => {
    const placed = await db
      .select({ position: schema.requestField.position })
      .from(schema.requestField);
    const position = Math.max(0, ...placed.map((field) => field.position));
    const stored = await db
      .insert(schema.requestField)
      .values([
        {
          key: `${key}_choice`,
          name: `${prefix} choice`,
          description: 'Where it happened.',
          kind: 'choice' as const,
          filledBy: 'company' as const,
          required: true,
          position: position + 1,
        },
        {
          key: `${key}_notes`,
          name: `${prefix} notes`,
          kind: 'long_text' as const,
          filledBy: 'staff' as const,
          placement: 'card' as const,
          position: position + 2,
        },
        ...(everyKind
          ? (
              [
                ['version', 'short_text'],
                ['seats', 'number'],
                ['due', 'date'],
                ['urgent', 'yes_no'],
                ['systems', 'choice'],
              ] as const
            ).map(([name, kind], index) => ({
              key: `${key}_${name}`,
              name: `${prefix} ${name}`,
              kind,
              filledBy: 'company' as const,
              multiple: kind === 'choice',
              position: position + 3 + index,
            }))
          : []),
      ])
      .returning({ id: schema.requestField.id, key: schema.requestField.key });
    const choice = stored[0];
    if (choice) {
      await db.insert(schema.requestFieldOption).values([
        { fieldId: choice.id, key: 'production', name: 'Production', position: 1 },
        {
          fieldId: choice.id,
          key: 'staging',
          name: 'Staging',
          position: 2,
          archivedAt: new Date(),
        },
      ]);
    }
    const systems = stored.find((field) => field.key === `${key}_systems`);
    if (systems) {
      await db.insert(schema.requestFieldOption).values([
        { fieldId: systems.id, key: 'web', name: 'Website', position: 1 },
        { fieldId: systems.id, key: 'api', name: 'API', position: 2 },
      ]);
    }
    return stored.map((field) => field.key);
  });
}

/**
 * Removes custom fields a test stored or added, with their options, the
 * values its requests hold for them and the history of those values.
 *
 * @param keys - The fields' keys.
 */
export async function removeFields(keys: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    const fields = await db
      .select({ id: schema.requestField.id })
      .from(schema.requestField)
      .where(inArray(schema.requestField.key, [...keys]));
    const ids = fields.map((field) => field.id);
    if (ids.length > 0) {
      await db.delete(schema.requestEntry).where(inArray(schema.requestEntry.fieldId, ids));
      await db
        .delete(schema.requestFieldChoice)
        .where(inArray(schema.requestFieldChoice.fieldId, ids));
      await db
        .delete(schema.requestFieldValue)
        .where(inArray(schema.requestFieldValue.fieldId, ids));
      await db
        .delete(schema.requestFieldOption)
        .where(inArray(schema.requestFieldOption.fieldId, ids));
      await db.delete(schema.requestField).where(inArray(schema.requestField.id, ids));
    }
  });
}

/**
 * Gives a test's own request a text for a field without going through the
 * app, as a colleague would have meanwhile: for the test of a change that
 * a colleague's came before. Its history doesn't say so.
 *
 * @param number - The request's number.
 * @param key - The field's key: a short or long text.
 * @param text - The text.
 */
export async function storeFieldText(number: number, key: string, text: string): Promise<void> {
  await withTestDatabase(async (db) => {
    const requestId = await requestIdOf(db, number);
    const found = firstRow(
      await db
        .select({ id: schema.requestField.id })
        .from(schema.requestField)
        .where(eq(schema.requestField.key, key)),
      'the field',
    );
    await db
      .insert(schema.requestFieldValue)
      .values({ requestId, fieldId: found.id, textValue: text })
      .onConflictDoUpdate({
        target: [schema.requestFieldValue.requestId, schema.requestFieldValue.fieldId],
        set: { textValue: text },
      });
  });
}

/**
 * Stores an SLA with times for two types (Hotfix around the clock, Bug in
 * business hours), for a test that looks at its page or changes it.
 *
 * @param name - Its name, unique to the test.
 * @returns Its ID.
 */
export async function storeSla(name: string): Promise<string> {
  return withTestDatabase(async (db) => {
    const { id } = firstRow(
      await db.insert(schema.sla).values({ name }).returning({ id: schema.sla.id }),
      'the stored SLA',
    );
    await db.insert(schema.slaTarget).values([
      {
        slaId: id,
        requestTypeKey: 'hotfix',
        counting: 'all_days',
        responseMinutes: 30,
        resolutionMinutes: 240,
      },
      {
        slaId: id,
        requestTypeKey: 'bug',
        counting: 'business_hours',
        responseMinutes: 240,
        resolutionMinutes: null,
      },
    ]);
    return id;
  });
}

/**
 * Removes SLAs a test stored or added, with their times, taking them from
 * the companies that have them.
 *
 * @param names - The SLAs' names.
 */
export async function removeSlas(names: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    const slas = db
      .select({ id: schema.sla.id })
      .from(schema.sla)
      .where(inArray(schema.sla.name, [...names]));
    // The companies that have them, and the requests' deadlines worked out with them, lose them
    // first: an SLA in use can't be deleted.
    await db.delete(schema.requestDeadline).where(inArray(schema.requestDeadline.slaId, slas));
    await db.delete(schema.companySla).where(inArray(schema.companySla.slaId, slas));
    await db.delete(schema.sla).where(inArray(schema.sla.name, [...names]));
  });
}

/**
 * Archives a stored SLA, as a staff Admin would; a company that has it keeps
 * it.
 *
 * @param slaId - The SLA's ID.
 */
export async function archiveStoredSla(slaId: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.update(schema.sla).set({ archivedAt: new Date() }).where(eq(schema.sla.id, slaId));
  });
}

/**
 * Gives a company an SLA, for a test that looks at its SLA tab; removing the
 * SLA with {@link removeSlas} takes it away again.
 *
 * @param slug - The company's URL name.
 * @param slaId - The SLA's ID.
 */
export async function giveCompanySla(slug: string, slaId: string): Promise<void> {
  const companyId = await findCompanyId(slug);
  await withTestDatabase(async (db) => {
    await db
      .insert(schema.companySla)
      .values({ companyId, slaId })
      .onConflictDoUpdate({ target: schema.companySla.companyId, set: { slaId } });
  });
}

/**
 * Moves a request, its history and its deadlines back in time, as though it
 * was raised that much earlier, so a test sees a deadline pass without
 * waiting for it. Its deadlines move with it, as the app would have worked
 * them out then.
 *
 * @param number - The request's number.
 * @param minutes - How far back.
 */
export async function backdateRequest(number: number, minutes: number): Promise<void> {
  const back = sql`make_interval(mins => ${minutes})`;
  await withTestDatabase(async (db) => {
    const requestId = await requestIdOf(db, number);
    await db
      .update(schema.request)
      .set({
        createdAt: sql`${schema.request.createdAt} - ${back}`,
        lastActivityAt: sql`${schema.request.lastActivityAt} - ${back}`,
      })
      .where(eq(schema.request.id, requestId));
    await db
      .update(schema.requestEntry)
      .set({ createdAt: sql`${schema.requestEntry.createdAt} - ${back}` })
      .where(eq(schema.requestEntry.requestId, requestId));
    await db
      .update(schema.requestDeadline)
      .set({
        appliesFrom: sql`${schema.requestDeadline.appliesFrom} - ${back}`,
        dueAt: sql`${schema.requestDeadline.dueAt} - ${back}`,
        soonAt: sql`${schema.requestDeadline.soonAt} - ${back}`,
      })
      .where(eq(schema.requestDeadline.requestId, requestId));
  });
}

/**
 * Stores deadlines for a request as the app would have worked them out with
 * an SLA, for a test that looks at how they show: its response an hour
 * overdue and its resolution paused half an hour over its four hours. Both
 * count as noted already, so nothing later adds lines about them.
 *
 * @param number - The request's number.
 * @param slaId - The SLA they were worked out with.
 */
export async function storeLateDeadlines(number: number, slaId: string): Promise<void> {
  await withTestDatabase(async (db) => {
    const [found] = await db
      .select({
        id: schema.request.id,
        companyId: schema.request.companyId,
        type: schema.request.type,
      })
      .from(schema.request)
      .where(eq(schema.request.number, number));
    if (!found?.companyId) {
      throw new Error(`No request ${number} in a company`);
    }
    const hourAgo = new Date(Date.now() - 60 * 60_000);
    const shared = {
      requestId: found.id,
      companyId: found.companyId,
      slaId,
      typeKey: found.type,
      counting: 'all_days' as const,
      appliesFrom: new Date(hourAgo.getTime() - 60 * 60_000),
      missedNotedAt: hourAgo,
    };
    await db.insert(schema.requestDeadline).values([
      {
        ...shared,
        kind: 'response',
        targetMinutes: 60,
        state: 'running',
        dueAt: hourAgo,
        soonAt: new Date(hourAgo.getTime() - 15 * 60_000),
        passedAt: hourAgo,
      },
      {
        ...shared,
        kind: 'resolution',
        targetMinutes: 240,
        state: 'paused',
        remainingSeconds: -30 * 60,
        passedAt: hourAgo,
      },
    ]);
  });
}

/**
 * Removes closed days a test added, and puts the business hours back to
 * their default, so the specs after it count times as they expect.
 *
 * @param days - The closed days' dates (`YYYY-MM-DD`).
 */
export async function resetSlaCalendar(days: readonly string[]): Promise<void> {
  await withTestDatabase(async (db) => {
    if (days.length > 0) {
      await db.delete(schema.slaClosedDay).where(inArray(schema.slaClosedDay.day, [...days]));
    }
    await db.delete(schema.setting).where(eq(schema.setting.key, 'slas.business_hours'));
  });
}

/**
 * Stores a saved reply (decision 0074) without going through the app: one
 * of a person's own, or a shared one.
 *
 * @param reply - The reply.
 * @param reply.title - Its title; make it the test's own.
 * @param reply.body - Its text, in Markdown.
 * @param reply.owner - Whose it is (their email), or `null` for a shared one.
 */
export async function storeSavedReply({
  title,
  body,
  owner,
}: {
  title: string;
  body: string;
  owner: string | null;
}): Promise<void> {
  await withTestDatabase(async (db) => {
    const ownerUserId = owner === null ? null : await userIdOf(db, owner);
    await db.insert(schema.savedReply).values({ ownerUserId, title, body });
  });
}

/**
 * Turns access tokens for the API on or off directly (decision 0081): on for
 * a test that makes a token, and off again after it, as on a fresh install,
 * so later specs don't show the Access tokens card.
 *
 * @param enabled - Whether people may make and use access tokens.
 */
export async function setApi(enabled: boolean): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'api.enabled': enabled }));
  });
}

/**
 * Revokes the access tokens with a name directly, as a test's `putBack`, so
 * a token a test made never works after it.
 *
 * @param name - The tokens' name.
 */
export async function revokeApiTokensNamed(name: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .update(schema.apiToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiToken.name, name), isNull(schema.apiToken.revokedAt)));
  });
}

/**
 * Adds an OAuth app that runs on a device (decision 0086), as a staff Admin
 * would on Settings › Integrations, for a test that connects it.
 *
 * @param name - Its name, unique to the test.
 * @param redirectUri - The one address people are sent back to.
 * @param own - For a company's own app (decision 0106).
 * @param own.company - The company's URL name.
 * @param own.connectedBy - The address of someone who is connected to it.
 * @returns Its client ID.
 */
export async function addOAuthApp(
  name: string,
  redirectUri: string,
  own?: { company: string; connectedBy: string },
): Promise<string> {
  const companyId = own ? await findCompanyId(own.company) : null;
  return withTestDatabase(async (db) => {
    const { id } = firstRow(
      await db
        .insert(schema.oauthApp)
        .values({
          name,
          kind: 'public',
          audience: companyId === null ? 'everyone' : 'company',
          companyId,
          scopes: ['read', 'write'],
          redirectUris: [redirectUri],
        })
        .returning({ id: schema.oauthApp.id }),
      'the app',
    );
    if (own) {
      const people = await db
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(eq(schema.user.email, own.connectedBy));
      await db
        .insert(schema.oauthGrant)
        .values({ appId: id, userId: firstRow(people, 'the person').id, scopes: ['read'] });
    }
    return id;
  });
}

/**
 * Removes the OAuth apps with a name and ends their connections directly, as
 * a test's `putBack`, so an app a test added never works after it.
 *
 * @param name - The apps' name.
 */
export async function removeOAuthAppsNamed(name: string): Promise<void> {
  await withTestDatabase(async (db) => {
    const now = new Date();
    const apps = await db
      .update(schema.oauthApp)
      .set({ removedAt: now })
      .where(and(eq(schema.oauthApp.name, name), isNull(schema.oauthApp.removedAt)))
      .returning({ id: schema.oauthApp.id });
    if (apps.length > 0) {
      await db
        .update(schema.oauthGrant)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(
              schema.oauthGrant.appId,
              apps.map(({ id }) => id),
            ),
            isNull(schema.oauthGrant.revokedAt),
          ),
        );
    }
  });
}

/**
 * Turns projects on or off (decision 0088), as a staff Admin's switch on the
 * General tab does. Off is how every other spec expects them: the sidebar
 * and the dashboard gain Projects while they're on.
 *
 * @param enabled - Whether projects are on.
 */
export async function setProjects(enabled: boolean): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.transaction((tx) => writeSettings(tx, { 'projects.enabled': enabled }));
  });
}

/**
 * Stores someone at a company, or in none, with a password, as the seed stores
 * its people, for a test that needs people of its own at a company of its own.
 * Not an Admin: a company's Admin needs MFA to sign in.
 *
 * @param person - Name, email and password.
 * @param person.name - Display name.
 * @param person.email - Email address.
 * @param person.password - Password.
 * @param companyId - Their company, or `null` for someone in none.
 * @param role - Their role there; Client when left out.
 * @returns The user's ID.
 */
export async function storePerson(
  person: { name: string; email: string; password: string },
  companyId: string | null,
  role: Exclude<CompanyRole, 'admin'> = 'client',
): Promise<string> {
  const password = await hashPassword(person.password);
  return withTestDatabase(async (db) =>
    db.transaction(async (tx) => {
      const created = firstRow(
        await tx
          .insert(schema.user)
          .values({ name: person.name, email: person.email, emailVerified: true })
          .returning({ id: schema.user.id }),
        'the new user',
      );
      await tx.insert(schema.account).values({
        userId: created.id,
        accountId: created.id,
        providerId: 'credential',
        password,
      });
      if (companyId !== null) {
        await tx.insert(schema.membership).values({ companyId, userId: created.id, role });
      }
      return created.id;
    }),
  );
}

/**
 * Stores a project directly (decision 0088), for a test about what's shown
 * of one rather than about creating it.
 *
 * @param values - Its key and name, and a description when it has one.
 * @param values.key - Its key, in capitals.
 * @param values.name - Its name.
 * @param values.description - Its description in Markdown; none when left out.
 */
export async function storeProject(values: {
  key: string;
  name: string;
  description?: string;
}): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.project).values(values);
  });
}

/**
 * The ID of a project, by its key.
 *
 * @param db - The database.
 * @param key - The project's key.
 * @returns Its ID.
 */
async function projectIdOf(db: Pick<TestDatabase, 'select'>, key: string): Promise<string> {
  const [found] = await db
    .select({ id: schema.project.id })
    .from(schema.project)
    .where(eq(schema.project.key, key));
  if (!found) {
    throw new Error(`No project with key ${key}`);
  }
  return found.id;
}

/**
 * Gives a company access to a project directly.
 *
 * @param key - The project's key.
 * @param companyId - The company.
 * @param level - Its level there.
 */
export async function storeProjectAccess(
  key: string,
  companyId: string,
  level: ProjectLevel,
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .insert(schema.projectCompany)
      .values({ projectId: await projectIdOf(db, key), companyId, level });
  });
}

/**
 * Makes a staff member one of a project's staff members directly.
 *
 * @param key - The project's key.
 * @param email - The staff member's email address.
 */
export async function storeProjectMember(key: string, email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db
      .insert(schema.projectMember)
      .values({ projectId: await projectIdOf(db, key), userId: await userIdOf(db, email) });
  });
}

/**
 * Stores a task in a project directly, as its next number (decision 0088),
 * for a test about what's shown of one rather than about creating it.
 *
 * @param key - The project's key.
 * @param values - What differs from a "Replace the hero image" task to do, of normal priority.
 * @returns The task's number with the key, e.g. `KEY-1`.
 */
export async function storeTask(
  key: string,
  values: Partial<Omit<typeof schema.task.$inferInsert, 'projectId' | 'number'>> = {},
): Promise<string> {
  return withTestDatabase(async (db) =>
    db.transaction(async (tx) => {
      const counted = firstRow(
        await tx
          .update(schema.project)
          .set({ lastNumber: sql`${schema.project.lastNumber} + 1` })
          .where(eq(schema.project.key, key))
          .returning({ id: schema.project.id, number: schema.project.lastNumber }),
        'the project',
      );
      await tx.insert(schema.task).values({
        projectId: counted.id,
        number: counted.number,
        title: 'Replace the hero image',
        ...values,
      });
      return `${key}-${counted.number}`;
    }),
  );
}

/**
 * The ID of a task, by its number with its key.
 *
 * @param db - The test database.
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @returns Its ID.
 */
async function taskIdOf(db: Pick<TestDatabase, 'select'>, reference: string): Promise<string> {
  const [key, number] = reference.split('-');
  const found = firstRow(
    await db
      .select({ id: schema.task.id })
      .from(schema.task)
      .innerJoin(schema.project, eq(schema.project.id, schema.task.projectId))
      .where(and(eq(schema.project.key, key ?? ''), eq(schema.task.number, Number(number)))),
    'the task',
  );
  return found.id;
}

/**
 * Assigns a task to someone directly, for a test about what's shown of the
 * tasks assigned to them (My tasks) rather than about assigning.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param email - The person's email address.
 */
export async function storeTaskAssignee(reference: string, email: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.taskParticipant).values({
      taskId: await taskIdOf(db, reference),
      userId: await userIdOf(db, email),
      role: 'assignee',
    });
  });
}

/**
 * Stores a task of a project as a subtask of another, directly, for a test
 * about what's shown of subtasks rather than about adding them: no history.
 *
 * @param key - The project's key.
 * @param parent - The parent's number with its key, e.g. `KEY-1`.
 * @param values - Anything that differs from a task of its own.
 * @returns The subtask's number with its key.
 */
export async function storeSubtask(
  key: string,
  parent: string,
  values: Partial<Omit<typeof schema.task.$inferInsert, 'projectId' | 'number' | 'parentId'>> = {},
): Promise<string> {
  const parentId = await withTestDatabase((db) => taskIdOf(db, parent));
  return storeTask(key, { ...values, parentId });
}

/**
 * Links two tasks of a project directly, for a test about what's shown of
 * links rather than about linking: no history. The pair is stored the way the
 * app stores it, the task with the lower ID first and the kind as seen from it.
 *
 * @param reference - The first task's number with its key, e.g. `KEY-1`.
 * @param kind - How it's linked to the other task, as seen from the first.
 * @param other - The other task's number with its key, e.g. `KEY-2`.
 */
export async function storeTaskLink(
  reference: string,
  kind: 'related' | 'blocks' | 'blocked_by',
  other: string,
): Promise<void> {
  await withTestDatabase(async (db) => {
    const first = await taskIdOf(db, reference);
    const second = await taskIdOf(db, other);
    const swapped = first > second;
    const flipped = { related: 'related', blocks: 'blocked_by', blocked_by: 'blocks' } as const;
    await db.insert(schema.taskLink).values({
      taskId: swapped ? second : first,
      otherTaskId: swapped ? first : second,
      kind: swapped ? flipped[kind] : kind,
    });
  });
}

/**
 * Links a request to a task directly, for a test about what's shown of the
 * link rather than about linking: no history, and nobody made it.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param requestNumber - The request's number.
 */
export async function storeTaskRequestLink(
  reference: string,
  requestNumber: number,
): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.taskRequestLink).values({
      taskId: await taskIdOf(db, reference),
      requestId: await requestIdOf(db, requestNumber),
    });
  });
}

/**
 * Adds an item at the end of a task's checklist, directly, ticked by the
 * person given or not ticked.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param text - What it says.
 * @param tickedBy - The email address of who ticked it, or nothing for an item that isn't.
 */
export async function storeChecklistItem(
  reference: string,
  text: string,
  tickedBy?: string,
): Promise<void> {
  await withTestDatabase(async (db) => {
    const taskId = await taskIdOf(db, reference);
    const checkedBy = tickedBy ? await userIdOf(db, tickedBy) : null;
    await db.insert(schema.taskChecklistItem).values({
      taskId,
      position: sql`(select coalesce(max(${schema.taskChecklistItem.position}), 0) + 1 from ${schema.taskChecklistItem} where ${schema.taskChecklistItem.taskId} = ${taskId})`,
      text,
      checkedBy,
      checkedAt: checkedBy ? new Date() : null,
    });
  });
}

/**
 * Stores a milestone of a project directly, for a test about what's shown of
 * milestones rather than about adding them.
 *
 * @param key - The project's key.
 * @param values - Its name, and anything else that differs from an open milestone without a date.
 * @param values.name - Its name.
 * @param values.description - A line about it; none when left out.
 * @param values.dueOn - Its due date as `YYYY-MM-DD`; none when left out.
 * @param values.closed - Store it as closed already.
 * @returns The milestone's ID.
 */
export async function storeMilestone(
  key: string,
  values: { name: string; description?: string; dueOn?: string; closed?: boolean },
): Promise<string> {
  return withTestDatabase(async (db) => {
    const { closed, ...rest } = values;
    const stored = firstRow(
      await db
        .insert(schema.projectMilestone)
        .values({
          ...rest,
          projectId: await projectIdOf(db, key),
          closedAt: closed ? new Date() : null,
        })
        .returning({ id: schema.projectMilestone.id }),
      'the milestone',
    );
    return stored.id;
  });
}

/**
 * Stores a label of a project directly, for a test about what's shown of
 * labels rather than about adding them.
 *
 * @param key - The project's key.
 * @param name - Its name; its key is the name in lower case, with underscores.
 * @param tone - Its tone, grey unless given.
 * @returns The label's ID.
 */
export async function storeLabel(
  key: string,
  name: string,
  tone?: (typeof schema.projectLabel.$inferInsert)['tone'],
): Promise<string> {
  return withTestDatabase(async (db) => {
    const stored = firstRow(
      await db
        .insert(schema.projectLabel)
        .values({
          projectId: await projectIdOf(db, key),
          key: name.toLowerCase().replaceAll(' ', '_'),
          name,
          tone,
        })
        .returning({ id: schema.projectLabel.id }),
      'the label',
    );
    return stored.id;
  });
}

/**
 * Puts a label on a task directly, with no history.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param labelId - The label's ID (`storeLabel`).
 */
export async function storeTaskLabel(reference: string, labelId: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.insert(schema.taskLabel).values({ taskId: await taskIdOf(db, reference), labelId });
  });
}

/**
 * Logs time on a task directly (decision 0093), as a row without the history
 * entry, for a test about what's shown of time rather than about logging it.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param email - The email address of who worked it.
 * @param values - What to set; anything left out gets a default.
 * @param values.workedOn - The day it was worked, `YYYY-MM-DD`; defaults to a fixed past day.
 * @param values.minutes - How long it took; defaults to 90.
 * @param values.description - What was done; defaults to a short line.
 */
export async function storeTaskTime(
  reference: string,
  email: string,
  values: { workedOn?: string; minutes?: number; description?: string } = {},
): Promise<void> {
  await withTestDatabase(async (db) => {
    const taskId = await taskIdOf(db, reference);
    const userId = await userIdOf(db, email);
    await db.insert(schema.taskTime).values({
      taskId,
      userId,
      workedOn: values.workedOn ?? '2026-01-03',
      minutes: values.minutes ?? 90,
      description: values.description ?? 'Drew the banner',
    });
  });
}

/**
 * Attaches a file to a task's description directly, row and file, as a sent
 * upload (decision 0089), for a test about what's shown of a task's files
 * rather than about attaching them. The file goes to the test server's
 * storage folder.
 *
 * @param reference - The task's number with its key, e.g. `KEY-1`.
 * @param file - The file.
 * @param file.name - Its name.
 * @param file.contentType - Its type, from the allow-list.
 * @param file.bytes - Its bytes.
 * @returns The attachment's ID.
 */
export async function storeTaskAttachment(
  reference: string,
  file: { name: string; contentType: string; bytes: Uint8Array<ArrayBuffer> },
): Promise<string> {
  const [key, number] = reference.split('-');
  const id = await withTestDatabase(async (db) => {
    const found = firstRow(
      await db
        .select({ id: schema.task.id })
        .from(schema.task)
        .innerJoin(schema.project, eq(schema.project.id, schema.task.projectId))
        .where(and(eq(schema.project.key, key ?? ''), eq(schema.task.number, Number(number)))),
      'the task',
    );
    return firstRow(
      await db
        .insert(schema.requestAttachment)
        .values({
          taskId: found.id,
          name: file.name,
          contentType: file.contentType,
          size: file.bytes.byteLength,
          uploadedAt: new Date(),
        })
        .returning({ id: schema.requestAttachment.id }),
      'the attachment',
    ).id;
  });
  await storageFor({ driver: 'local', dir: ATTACHMENTS_DIR }).put(
    attachmentKey(id),
    file.bytes,
    file.contentType,
  );
  return id;
}

/**
 * Removes a project a test made, with who's in it, as a test's `putBack`:
 * the specs after it never meet it. Nothing happens when there's none.
 *
 * @param key - The project's key.
 */
export async function removeProject(key: string): Promise<void> {
  await withTestDatabase(async (db) => {
    await db.delete(schema.project).where(eq(schema.project.key, key));
  });
}
