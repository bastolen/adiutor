/**
 * @file Empties the local development database and fills it with test data
 * covering every role, company state and sign-in setup, for trying out
 * sign-in, MFA, permissions and invitations by hand.
 *
 * Usage: `pnpm db:seed --yes [--admin-mail <your address>]` or `pnpm db:seed
 * --docs --yes` (asks for `--yes` because it deletes all data). `--admin-mail` adds a staff Admin with your
 * own address and no password, so you can sign in with an email link or with
 * a GitHub, Google or Microsoft account that has that address verified. `--docs` seeds
 * the same people, requests and files with the names the documentation's
 * pictures show (see below), and can't be combined with `--admin-mail`.
 * It reads the same configuration as the app (`.env`, validated by
 * `src/lib/env.ts`, so a missing or invalid variable stops it before anything
 * is written) and refuses to run (`src/lib/dev-seed-guard.ts`) with
 * `NODE_ENV=production`, with a `BETTER_AUTH_URL` that isn't on this computer
 * (`localhost`, `127.0.0.1`, `[::1]` or a `.localhost` name: a server's `.env`
 * often has no `NODE_ENV`, but never a local app address), against a
 * database on another computer or against a `_test` database. Sign in at
 * `/auth`; emails arrive in Mailpit (http://localhost:8025).
 *
 * Accounts (all test values for local development only):
 *
 * | Email | Name | Where and role | Sign-in | MFA |
 * | --- | --- | --- | --- | --- |
 * | your `--admin-mail` address (optional) | from the address, e.g. "You" for `you@…` | Staff: Admin | email link, GitHub, Google or Microsoft (verified email) | none yet, so the Security page asks for it |
 * | `admin@adiutor.test` | Alex Admin | Staff: Admin | password | authenticator app (setup key and backup codes printed) |
 * | `manager@adiutor.test` | Morgan Manager | Staff: Manager | password | authenticator app (setup key printed) |
 * | `manager.email@adiutor.test` | Mel Manager | Staff: Manager | password | email codes only, which don't count for Managers, so the Security page asks for more |
 * | `manager.nomfa@adiutor.test` | Max Manager | Staff: Manager | password | none, so the Security page asks for it |
 * | `finance@adiutor.test` | Frankie Finance | Staff: Finance | password | none (recommended) |
 * | `support@adiutor.test` | Sam Support | Staff: Support, and Client in Alpha | password | none |
 * | `alpha.admin@adiutor.test` | Avery Alpha | Alpha: Admin | password | authenticator app (setup key printed), as company Admins need MFA |
 * | `alpha.client@adiutor.test` | Casey Client | Alpha: Client | password | email codes |
 * | `alpha.watcher@adiutor.test` | Wren Watcher | Alpha: Watcher | password | none |
 * | `multi@adiutor.test` | Mika Multi | Alpha: Watcher, Beta: Admin | password | none, so as Beta's Admin the Security page asks for it |
 * | `beta.admin@adiutor.test` | Blake Beta | Beta: Admin | email link only (no password) | none, so the Security page asks for it |
 * | `beta.client@adiutor.test` | Unverified Uma | Beta: Client | password, email not verified | none |
 * | `gamma.admin@adiutor.test` | Gale Gamma | Gamma (deactivated): Admin | password | none (not required: the company is deactivated) |
 * | `gamma.client@adiutor.test` | Gus Gamma | Gamma (deactivated): Client | password | none |
 * | `drifter@adiutor.test` | Dana Drifter | no company | password | none |
 * | `github.admin@adiutor.test` | Gita GitHub | Staff: Admin | GitHub only (no password; username `gita-github`), GitHub 2FA on | provider MFA while GitHub sign-in is configured (`GITHUB_CLIENT_ID`/`SECRET`), otherwise "Needs MFA" and a dashboard warning for staff Admins (can't really sign in without that GitHub account) |
 * | `former@adiutor.test` | Fran Former | Alpha: Client | password, account deactivated | none |
 *
 * Every password is {@link SEED_PASSWORD}. Staff is named "Adiutor Tests"
 * (staff have a platform role on their account), with an open staff
 * invitation and a staff invite link. Companies: "Adiutor Tests Alpha",
 * "Adiutor Tests Beta", "Adiutor Tests Gamma" (deactivated), "Adiutor Tests
 * Delta" (just added: no members yet, only an open invitation for its Admin)
 * and "Adiutor Tests Epsilon" (deactivated, and to be deleted, see below).
 * Alpha also has open, expired and revoked
 * invitations (one due for its expiry reminder, see `pnpm jobs:run`), and
 * active, used, expired and revoked invite links. The open invitations are
 * emailed for real (to Mailpit with the default `SMTP_URL`), and the links
 * that can still be used are printed at the end. Users have varied "last
 * active" times, the audit log has some sample events, and Logs → Errors
 * has sample errors from the last few days (`scripts/sample-errors.ts`).
 * Alpha, Beta and Gamma have sample requests in every status, with replies
 * and changes from both sides (`scripts/sample-requests.ts`), and Alpha,
 * Beta and the staff a year of closed requests before them, numbered after
 * them, so the reports and their graphs have something to show
 * (`scripts/sample-history.ts`); some of
 * them have files attached: screenshots, invoices, a log and a status report,
 * on descriptions, replies and an internal note (`scripts/sample-attachments/`).
 * The files go to `.local/attachments` in the main checkout
 * ({@link seedAttachmentsDir}; `.local/attachments-docs` with `--docs`), which the seed chooses as the attachments'
 * storage, unless `ATTACHMENTS_STORAGE` in `.env` chooses one (or `off`: then
 * no files). Attaching files stays off, as on a
 * new install; turn it on in Settings › Requests to try uploading.
 * Two SLAs, Standard and Priority, have times for the built-in request types;
 * Alpha and Gamma have Standard, Beta Priority and Delta none, and three
 * closed days around the new year are added (`seedSlas`); the business hours
 * keep their default; the SLAs were given before the year of history began.
 * The sample requests get the deadlines their history
 * gives them (met, missed, paused, overdue or ended), and a line in their
 * conversation for each miss, as the job would have noted it.
 * Logging time is on, rounded up to a quarter of an hour, and Sam and Morgan
 * have logged time on a few sample requests (`scripts/sample-time.ts`): one
 * entry that doesn't count, and one on an internal request, and two entries at Alpha from a
 * request that was deleted for good (decision 0099); and on many of
 * the year's requests, without changing what's left of the bundles today. Alpha and Beta
 * have bundles of reserved hours (`scripts/sample-bundles.ts`): Alpha one
 * that expired, a current one that was corrected and one to come, Beta an
 * hour that's nearly used up. Three tags, "Billing", "Onboarding" and
 * "Urgent fix", sit on a few sample requests (`seedTags`, decision 0073),
 * without lines in their history. Three custom fields, "Order number" (the
 * company's, required), "Environment" (the company's, one of Production and
 * Staging) and "Root cause" (the staff's own, in the Fields card), are filled
 * in on a few sample requests (`seedFields`, decision 0078), also without
 * lines in their history. Two shared saved replies and one of Alex Admin's
 * own, a related link and a merged duplicate on the checkout request, one
 * more duplicate still to merge, ratings (turned on) on done requests of the
 * last few months, a request raised by email and a reply sent by email
 * (`scripts/seed-request-extras.ts`, decisions 0072, 0074, 0077 and 0079)
 * are added too. Projects are turned on, with five sample projects
 * (`scripts/seed-projects.ts`, decision 0088): "Website relaunch" (WEB) with
 * milestones, labels, fourteen tasks in every status, subtasks, a checklist,
 * links, comments, logged time and two linked requests, "Mobile app" (APP)
 * for Alpha, the staff-only "Intranet" (INT) and the archived "Old website"
 * (OLD) and the archived "Legacy portal" (LEG), whose deletion is planned in
 * 10 days (the key PORT is kept as taken by a project that was deleted).
 * Alpha has a finished copy of its data on its Data tab, as its Admin asked
 * for it (`seedCompanyCopy`, decision 0102).
 * "Adiutor Tests Epsilon" is deactivated, has one request and no members, and
 * its deletion is planned in 12 days (`seedCompanyDeletion`, decision 0104).
 *
 * With `--docs` the accounts are the same, on `@adiutor.dev` instead of
 * `@adiutor.test`, the staff is named "Adiutor" and the companies "Adiutor
 * Alpha", "Adiutor Beta", "Adiutor Gamma", "Adiutor Delta" and "Adiutor
 * Epsilon" (URL names `adiutor-alpha` and so on), in the sample requests,
 * files, errors and invitations too ({@link DOCS_SEED_NAMES} in `scripts/seed-names.ts`; the
 * default names are {@link TEST_SEED_NAMES}). Its files go to
 * `.local/attachments-docs`, so they never replace those of the development
 * data. The owner's own account must never be in a documentation picture,
 * which is why `--docs` refuses `--admin-mail`.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { hashPassword, symmetricEncrypt } from 'better-auth/crypto';
import { and, eq, inArray, isNotNull, lte, max, ne, sql } from 'drizzle-orm';

import { db, type DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { type InvitationEmailProps, invitationEmail } from '../src/emails/invitation';
import type { CompanyRole, PlatformRole, Role } from '../src/lib/authz/roles';
import { defined, firstRow } from '../src/lib/defined';
import { DELETION_WAIT_DAYS } from '../src/lib/deletion';
import devSeedRefusal from '../src/lib/dev-seed-guard';
import { sendEmail } from '../src/lib/email';
import { appUrl, env } from '../src/lib/env';
import { DEFAULT_LOCALE, LOCALES } from '../src/lib/i18n/locales';
import { INVITATION_VALID_DAYS } from '../src/lib/invitation-lifetimes';
import { OAUTH_CLIENT_SECRET_PREFIX, OAUTH_SECRET_START_LENGTH } from '../src/lib/oauth';
import { encryptionKey, parseAuthSecrets } from '../src/lib/sign-in/auth-secrets';
import { generateToken, hashToken } from '../src/lib/sign-in/tokens';
import { storageFromEnvironment } from '../src/lib/storage';
import { emailSchema } from '../src/lib/validation';
import { makeCompanyCopy } from '../src/server/company-copy';
import { syncDeadlines } from '../src/server/requests';
import { addSetting, writeSettings } from '../src/server/settings';
import { activeStorage, sealStorage, storageFor } from '../src/server/storage';
import emptyDatabase from '../tests/database/empty-database';
import storeRequests from '../tests/database/store-requests';
import runScript from './run-script';
import attachSampleFiles, { noStorageMessage, summaryLines } from './sample-attachments';
import storeSampleBundles from './sample-bundles';
import { sampleErrors } from './sample-errors';
import { storeSampleHistory } from './sample-history';
import sampleRequests from './sample-requests';
import storeSampleTime, { SAMPLE_TIME_ROUNDING, storeDeletedRequestTime } from './sample-time';
import {
  ADMIN_BACKUP_CODES,
  ADMIN_TOTP_SECRET,
  ALPHA_ADMIN_TOTP_SECRET,
  DOCS_SEED_NAMES,
  MANAGER_TOTP_SECRET,
  SEED_PASSWORD,
  type SeedNames,
  seedAddress,
  TEST_SEED_NAMES,
} from './seed-names';
import seedProjects from './seed-projects';
import seedRequestExtras from './seed-request-extras';

/** Characters of RFC 4648 base32, for the authenticator setup key. */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** One day in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/**
 * Adiutor's default time zone in the dev data, and the zone of every seeded
 * account except the developer's own Admin, whose browser saves theirs on
 * their first visit, as it would for anyone new.
 */
const DEV_TIME_ZONE = 'Europe/Amsterdam';

/**
 * The folder the seed keeps the sample attachments in, when the environment
 * chooses no storage: `.local/attachments` (which git ignores) in the main
 * checkout, also when the seed runs in a git worktree, which shares the main
 * checkout's `.env` and so its database, but takes its own files with it when
 * it's removed. Outside git, in the folder the seed runs from.
 *
 * @param names - The names of the seeded data, which choose the folder (`.local/attachments-docs`
 *   for the documentation's, so its files never replace the development data's).
 * @returns The folder, as an absolute path.
 */
function seedAttachmentsDir(names: SeedNames): string {
  let checkout = process.cwd();
  try {
    // The main checkout's `.git`, from a worktree too.
    const gitDir = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    checkout = dirname(gitDir);
  } catch {
    // Not in a git checkout: the folder the seed runs from.
  }
  return join(checkout, '.local', names.attachmentsFolder);
}

/**
 * Makes a display name from an email address: its local part, capitalised.
 *
 * @param email - The address, e.g. `you@adiutor.dev`.
 * @returns The name, e.g. "You".
 */
function nameFromEmail(email: string): string {
  const local = email.slice(0, email.indexOf('@'));
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/**
 * Encodes text as base32 without padding, the setup key format
 * authenticator apps accept.
 *
 * @param text - The raw secret.
 * @returns The setup key, grouped in fours.
 */
function toSetupKey(text: string): string {
  const bits = [...Buffer.from(text, 'utf8')]
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('');
  const chars = (bits.match(/.{1,5}/g) ?? []).map(
    (chunk) => BASE32_ALPHABET[parseInt(chunk.padEnd(5, '0'), 2)],
  );
  return chars
    .join('')
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

/**
 * A date relative to now.
 *
 * @param days - Days from now (negative for the past).
 * @returns The date.
 */
function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY);
}

/** What the seed was asked for, once every check passed. */
interface SeedOptions {
  /** The developer's own address for a staff Admin without a password (`--admin-mail`), if given. */
  adminMail: string | null;
  /** The names the data gets: the documentation's with `--docs`, else the test data's. */
  names: SeedNames;
}

/**
 * Reads the options and runs every check before anything is written: the
 * guard against seeding anything but a local development database, a usable
 * `--admin-mail` (never with `--docs`), and `--yes`.
 *
 * @returns The options, or `null` (with the reason printed) when the seed mustn't run.
 */
function readOptions(): SeedOptions | null {
  const { values } = parseArgs({
    options: {
      yes: { type: 'boolean', default: false },
      'admin-mail': { type: 'string' },
      docs: { type: 'boolean', default: false },
    },
  });
  const databaseUrl = new URL(env.DATABASE_URL);

  const refusal = devSeedRefusal({
    nodeEnv: env.NODE_ENV,
    databaseUrl: env.DATABASE_URL,
    authUrl: env.BETTER_AUTH_URL,
  });
  if (refusal) {
    console.error(refusal);
    return null;
  }
  if (values.docs && values['admin-mail'] !== undefined) {
    console.error(
      "--docs is for the documentation's pictures, which must never show your own account: use --docs without --admin-mail.",
    );
    return null;
  }
  let adminMail: string | null = null;
  if (values['admin-mail'] !== undefined) {
    const parsed = emailSchema.safeParse(values['admin-mail']);
    if (!parsed.success) {
      console.error('--admin-mail needs a valid email address, e.g. --admin-mail you@adiutor.dev.');
      return null;
    }
    if (parsed.data.endsWith(`@${TEST_SEED_NAMES.domain}`)) {
      console.error(
        `--admin-mail is for your own address; @${TEST_SEED_NAMES.domain} addresses belong to the seeded accounts.`,
      );
      return null;
    }
    adminMail = parsed.data;
  }
  if (!values.yes) {
    console.error(
      `This deletes ALL data in ${databaseUrl.pathname.slice(1)}. Run again with --yes.`,
    );
    return null;
  }
  return { adminMail, names: values.docs ? DOCS_SEED_NAMES : TEST_SEED_NAMES };
}

/** Where the seed writes, and the secrets it writes accounts with. */
interface Seeding {
  /** The seed's transaction. */
  tx: DatabaseTransaction;
  /** The names of the seeded data. */
  names: SeedNames;
  /** The hash of {@link SEED_PASSWORD}, for every account that has a password. */
  passwordHash: string;
  /** The key authenticator secrets are encrypted with, as the app will decrypt them. */
  encryptionSecret: ReturnType<typeof encryptionKey>;
}

/**
 * Creates a company.
 *
 * @param tx - The seed's transaction.
 * @param name - Company name.
 * @param slug - URL name.
 * @param deactivated - Whether it's deactivated.
 * @returns Its ID.
 */
async function addCompany(
  tx: DatabaseTransaction,
  name: string,
  slug: string,
  deactivated = false,
): Promise<string> {
  const created = firstRow(
    await tx
      .insert(schema.company)
      .values({ name, slug, deactivatedAt: deactivated ? daysFromNow(-3) : null })
      .returning({ id: schema.company.id }),
    'the new company',
  );
  return created.id;
}

/**
 * Creates a user, optionally with a password.
 *
 * @param seeding - Where to write, and the password's hash.
 * @param email - Email address.
 * @param name - Display name.
 * @param options - Extras.
 * @param options.password - Give them the shared test password.
 * @param options.verified - Whether their email counts as verified.
 * @param options.twoFactor - Whether two-step verification is on.
 * @param options.lastActiveMinutesAgo - When they were last active, or `null` for never.
 * @param options.deactivated - Whether the account is deactivated.
 * @param options.timeZone - Their saved time zone, or `null` for none yet.
 * @returns Their ID.
 */
async function addUser(
  seeding: Seeding,
  email: string,
  name: string,
  {
    password = true,
    verified = true,
    twoFactor = false,
    lastActiveMinutesAgo = 60,
    deactivated = false,
    timeZone = DEV_TIME_ZONE,
  }: {
    password?: boolean;
    verified?: boolean;
    twoFactor?: boolean;
    lastActiveMinutesAgo?: number | null;
    deactivated?: boolean;
    timeZone?: string | null;
  } = {},
): Promise<string> {
  const { tx } = seeding;
  const created = firstRow(
    await tx
      .insert(schema.user)
      .values({
        email,
        name,
        emailVerified: verified,
        twoFactorEnabled: twoFactor,
        createdAt: daysFromNow(-30),
        lastActiveAt:
          lastActiveMinutesAgo === null
            ? null
            : new Date(Date.now() - lastActiveMinutesAgo * 60_000),
        deactivatedAt: deactivated ? daysFromNow(-5) : null,
        timeZone,
      })
      .returning({ id: schema.user.id }),
    'the new user',
  );
  if (password) {
    await tx.insert(schema.account).values({
      userId: created.id,
      accountId: created.id,
      providerId: 'credential',
      password: seeding.passwordHash,
    });
  }
  return created.id;
}

/**
 * Sets up an authenticator app for a user, storing its secret and backup
 * codes encrypted, as Better Auth does.
 *
 * @param seeding - Where to write, and the key to encrypt with.
 * @param userId - The user.
 * @param rawSecret - The authenticator's setup key.
 * @param backupCodes - The backup codes they hold.
 */
async function addAuthenticator(
  seeding: Seeding,
  userId: string,
  rawSecret: string,
  backupCodes: string[] = [],
): Promise<void> {
  const key = seeding.encryptionSecret;
  await seeding.tx.insert(schema.twoFactor).values({
    userId,
    secret: await symmetricEncrypt({ key, data: rawSecret }),
    backupCodes: await symmetricEncrypt({ key, data: JSON.stringify(backupCodes) }),
    verified: true,
  });
}

/**
 * Puts a user on the staff with a platform role.
 *
 * @param tx - The seed's transaction.
 * @param userId - The user.
 * @param role - Their role on the staff.
 */
async function addToStaff(
  tx: DatabaseTransaction,
  userId: string,
  role: PlatformRole,
): Promise<void> {
  await tx.update(schema.user).set({ platformRole: role }).where(eq(schema.user.id, userId));
}

/**
 * Gives a user a role in a company.
 *
 * @param tx - The seed's transaction.
 * @param companyId - The company.
 * @param userId - The user.
 * @param role - Their role there.
 */
async function addMember(
  tx: DatabaseTransaction,
  companyId: string,
  userId: string,
  role: CompanyRole,
): Promise<void> {
  await tx
    .insert(schema.membership)
    .values({ companyId, userId, role, createdAt: daysFromNow(-25) });
}

/** The seeded companies' IDs. */
interface SeededCompanies {
  /** The first company, Alpha: every company role. */
  alpha: string;
  /** The second company, Beta: an email-link-only Admin and an unverified Client. */
  beta: string;
  /** The third company, Gamma, deactivated. */
  gamma: string;
  /** The fourth company, Delta, just added: no members yet. */
  delta: string;
}

/**
 * Sets Adiutor up, as setup would: the staff name and the other settings
 * setup writes, then the companies.
 *
 * @param tx - The seed's transaction.
 * @param names - The names of the seeded data.
 * @returns The companies' IDs.
 */
async function seedSetup(tx: DatabaseTransaction, names: SeedNames): Promise<SeededCompanies> {
  await addSetting(tx, 'setup.completed_at', new Date());
  await writeSettings(tx, {
    'staff.name': names.staff,
    'staff.default_locale': DEFAULT_LOCALE,
    'staff.offered_locales': [...LOCALES],
    'staff.default_time_zone': DEV_TIME_ZONE,
  });
  const { alpha, beta, gamma, delta } = names.companies;
  return {
    alpha: await addCompany(tx, alpha.name, alpha.slug),
    beta: await addCompany(tx, beta.name, beta.slug),
    gamma: await addCompany(tx, gamma.name, gamma.slug, true),
    delta: await addCompany(tx, delta.name, delta.slug),
  };
}

/** The staff members the later steps name. */
interface SeededStaff {
  /** Alex Admin (`admin@…`). */
  admin: string;
  /** Morgan Manager (`manager@…`). */
  manager: string;
  /** Sam Support (`support@…`), also a Client in Alpha. */
  support: string;
}

/**
 * Adds the staff, in every role and sign-in setup: first the developer's own
 * Admin (`--admin-mail`), for signing in with an email link or a GitHub or
 * Google account that has that address verified.
 *
 * @param seeding - Where to write.
 * @param adminMail - The developer's own address, if given.
 * @returns The IDs of the staff members the later steps name.
 */
async function seedStaff(seeding: Seeding, adminMail: string | null): Promise<SeededStaff> {
  const { tx, names } = seeding;
  if (adminMail) {
    const ownAdmin = await addUser(seeding, adminMail, nameFromEmail(adminMail), {
      password: false,
      lastActiveMinutesAgo: null,
      // Their browser saves theirs the first time they sign in.
      timeZone: null,
    });
    await addToStaff(tx, ownAdmin, 'platform_admin');
  }

  const admin = await addUser(seeding, seedAddress(names, 'admin'), 'Alex Admin', {
    twoFactor: true,
    lastActiveMinutesAgo: 3,
  });
  await addToStaff(tx, admin, 'platform_admin');
  await addAuthenticator(seeding, admin, ADMIN_TOTP_SECRET, ADMIN_BACKUP_CODES);

  const manager = await addUser(seeding, seedAddress(names, 'manager'), 'Morgan Manager', {
    twoFactor: true,
  });
  await addToStaff(tx, manager, 'manager');
  await addAuthenticator(seeding, manager, MANAGER_TOTP_SECRET);
  await addToStaff(
    tx,
    await addUser(seeding, seedAddress(names, 'manager.email'), 'Mel Manager', { twoFactor: true }),
    'manager',
  );
  await addToStaff(
    tx,
    await addUser(seeding, seedAddress(names, 'manager.nomfa'), 'Max Manager'),
    'manager',
  );
  await addToStaff(
    tx,
    await addUser(seeding, seedAddress(names, 'finance'), 'Frankie Finance', {
      lastActiveMinutesAgo: 3 * 24 * 60,
    }),
    'finance',
  );

  // An Admin who only signs in with GitHub, whose GitHub account has 2FA: protected without
  // setting anything up in Adiutor, while GitHub sign-in is configured (otherwise their GitHub
  // MFA doesn't count: they show as "Needs MFA", and staff Admins see a dashboard warning).
  const githubAdmin = await addUser(seeding, seedAddress(names, 'github.admin'), 'Gita GitHub', {
    password: false,
    lastActiveMinutesAgo: 26 * 60,
  });
  await addToStaff(tx, githubAdmin, 'platform_admin');
  await tx.insert(schema.account).values({
    userId: githubAdmin,
    accountId: '1000001',
    providerId: 'github',
    mfaVerified: true,
    // Its GitHub username, shown next to the account (`accountName`).
    accountName: 'gita-github',
  });
  const support = await addUser(seeding, seedAddress(names, 'support'), 'Sam Support');
  await addToStaff(tx, support, 'support');
  return { admin, manager, support };
}

/** The company members the later steps name. */
interface SeededMembers {
  /** Avery Alpha, Alpha's Admin. */
  alphaAdmin: string;
  /** Casey Client, a Client in Alpha. */
  alphaClient: string;
  /** Mika Multi, a Watcher in Alpha and Beta's Admin. */
  multi: string;
  /** Gale Gamma, the deactivated Gamma's Admin. */
  gammaAdmin: string;
  /** Fran Former, a Client in Alpha whose account is deactivated. */
  former: string;
}

/**
 * Adds the companies' members, and the accounts in no company: every
 * company role, a staff member who's also a company member, someone in two
 * companies, someone without a company and a deactivated account.
 *
 * @param seeding - Where to write.
 * @param companies - The companies.
 * @param staff - The staff ({@link seedStaff}).
 * @returns The IDs of the members the later steps name.
 */
async function seedMembers(
  seeding: Seeding,
  companies: SeededCompanies,
  staff: SeededStaff,
): Promise<SeededMembers> {
  const { tx, names } = seeding;
  const { alpha, beta, gamma } = companies;

  // Alpha: every company role, a staff member who's also a company member, and someone in two companies.
  const alphaAdmin = await addUser(seeding, seedAddress(names, 'alpha.admin'), 'Avery Alpha', {
    twoFactor: true,
  });
  await addAuthenticator(seeding, alphaAdmin, ALPHA_ADMIN_TOTP_SECRET);
  await addMember(tx, alpha, alphaAdmin, 'admin');
  const alphaClient = await addUser(seeding, seedAddress(names, 'alpha.client'), 'Casey Client', {
    twoFactor: true,
  });
  await addMember(tx, alpha, alphaClient, 'client');
  await addMember(
    tx,
    alpha,
    await addUser(seeding, seedAddress(names, 'alpha.watcher'), 'Wren Watcher'),
    'watcher',
  );
  await addMember(tx, alpha, staff.support, 'client');
  const multi = await addUser(seeding, seedAddress(names, 'multi'), 'Mika Multi');
  await addMember(tx, alpha, multi, 'watcher');

  // Beta: an email-link-only Admin, an unverified Client, and the multi-company user as Admin.
  await addMember(
    tx,
    beta,
    await addUser(seeding, seedAddress(names, 'beta.admin'), 'Blake Beta', { password: false }),
    'admin',
  );
  await addMember(
    tx,
    beta,
    await addUser(seeding, seedAddress(names, 'beta.client'), 'Unverified Uma', {
      verified: false,
    }),
    'client',
  );
  await addMember(tx, beta, multi, 'admin');

  // Gamma: deactivated, so its members can't open it (staff still can).
  const gammaAdmin = await addUser(seeding, seedAddress(names, 'gamma.admin'), 'Gale Gamma');
  await addMember(tx, gamma, gammaAdmin, 'admin');
  await addMember(
    tx,
    gamma,
    await addUser(seeding, seedAddress(names, 'gamma.client'), 'Gus Gamma'),
    'client',
  );

  // Someone without a company (e.g. removed from one).
  await addUser(seeding, seedAddress(names, 'drifter'), 'Dana Drifter', {
    lastActiveMinutesAgo: null,
  });

  // A deactivated account: it can't sign in until an Admin reactivates it.
  const former = await addUser(seeding, seedAddress(names, 'former'), 'Fran Former', {
    deactivated: true,
    lastActiveMinutesAgo: 9 * 24 * 60,
  });
  await addMember(tx, alpha, former, 'client');
  return { alphaAdmin, alphaClient, multi, gammaAdmin, former };
}

/** Everyone the seed's later steps name: the staff and the company members. */
type SeededPeople = SeededStaff & SeededMembers;

/**
 * Adds what has happened so far: sample audit events (so the user detail
 * page has a history), sample errors (so Logs → Errors has references to look
 * up), sample requests (so the request pages have every status, type and
 * kind of history) and a year of closed requests with the time logged on
 * them after those (so the reports have every month).
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies.
 * @param people - The people.
 * @param names - The names of the seeded data.
 */
async function seedHistory(
  tx: DatabaseTransaction,
  companies: SeededCompanies,
  people: SeededPeople,
  names: SeedNames,
): Promise<void> {
  const { alpha, beta, gamma } = companies;
  const { admin, manager, support, alphaAdmin, alphaClient, multi, gammaAdmin, former } = people;
  await tx.insert(schema.auditEvent).values([
    {
      action: 'sign_in_failed',
      targetUserId: admin,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/144.0',
      details: { method: 'password', email: seedAddress(names, 'admin') },
      at: daysFromNow(-2),
    },
    {
      action: 'sign_in',
      actorUserId: admin,
      targetUserId: admin,
      ip: '198.51.100.24',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/141.0.0.0 Safari/537.36',
      details: { method: 'password_and_authenticator' },
      at: daysFromNow(-1),
    },
    {
      action: 'role_changed',
      actorUserId: alphaAdmin,
      targetUserId: multi,
      companyId: alpha,
      details: { from: 'client', to: 'watcher' },
      at: daysFromNow(-4),
    },
    {
      action: 'account_deactivated',
      actorUserId: former,
      targetUserId: former,
      details: { self: true },
      at: daysFromNow(-5),
    },
  ]);

  const errors = sampleErrors({ admin, manager, support, alphaAdmin, multi }, names);
  await tx.insert(schema.appError).values(errors.appErrors);
  await tx.insert(schema.signInError).values(errors.signInErrors);

  const numbers = await storeRequests(
    tx,
    sampleRequests(
      {
        alpha,
        beta,
        gamma,
        alphaAdmin,
        alphaClient,
        multi,
        gammaAdmin,
        support,
        manager,
      },
      names,
    ),
  );
  await storeSampleHistory(
    tx,
    { alpha, beta, alphaAdmin, alphaClient, multi, support, manager },
    (numbers.at(-1) ?? 0) + 1,
    DEV_TIME_ZONE,
  );
}

/**
 * Chooses the seed's folder ({@link seedAttachmentsDir}) as the attachments' storage, as a
 * staff Admin would on the Requests tab: the folder made and marked as
 * Adiutor's, and saved in Settings. Nothing when the server's environment
 * chooses the storage, or turns attachments off.
 *
 * @param tx - The seed's transaction.
 * @param names - The names of the seeded data, which choose the folder.
 */
async function seedAttachmentStorage(tx: DatabaseTransaction, names: SeedNames): Promise<void> {
  if (storageFromEnvironment(env).state !== 'unset') {
    return;
  }
  const config = { driver: 'local', dir: seedAttachmentsDir(names) } as const;
  await mkdir(config.dir, { recursive: true });
  const storage = storageFor(config);
  await storage.setUp();
  storage.close();
  await writeSettings(tx, { 'attachments.storage': await sealStorage(config) });
}

/** The SLAs the seed adds: a name and, per built-in request type, its counting and times in minutes. */
const SEED_SLAS: readonly {
  name: string;
  targets: readonly {
    type: string;
    counting: 'all_days' | 'working_days' | 'business_hours';
    response: number | null;
    resolution: number | null;
  }[];
}[] = [
  {
    name: 'Standard',
    targets: [
      { type: 'hotfix', counting: 'business_hours', response: 60, resolution: 8 * 60 },
      { type: 'bug', counting: 'business_hours', response: 4 * 60, resolution: 40 * 60 },
      { type: 'support', counting: 'business_hours', response: 8 * 60, resolution: 24 * 60 },
      { type: 'new_feature', counting: 'working_days', response: 24 * 60, resolution: null },
    ],
  },
  {
    name: 'Priority',
    targets: [
      { type: 'hotfix', counting: 'all_days', response: 30, resolution: 4 * 60 },
      { type: 'bug', counting: 'all_days', response: 60, resolution: 24 * 60 },
      { type: 'support', counting: 'business_hours', response: 2 * 60, resolution: 8 * 60 },
      { type: 'new_feature', counting: 'working_days', response: 8 * 60, resolution: null },
    ],
  },
];

/** The closed days the seed adds. */
const SEED_CLOSED_DAYS = [
  { day: '2026-12-25', name: 'Christmas Day' },
  { day: '2026-12-26', name: 'Boxing Day' },
  { day: '2027-01-01', name: 'New Year’s Day' },
] as const;

/**
 * Adds two SLAs with times for the built-in request types, gives Alpha and
 * Gamma (deactivated, so its period counts as inactive) Standard and Beta
 * Priority, leaving Delta without one, 90 days ago, and adds a few closed
 * days (decision 0061); then works out the sample requests' deadlines from
 * their history, with a line for each miss where it happened. The business
 * hours keep their default, 09:00 to 17:00 on weekdays.
 *
 * @param tx - The seeding transaction.
 * @param companies - The seeded companies.
 */
async function seedSlas(tx: DatabaseTransaction, companies: SeededCompanies): Promise<void> {
  const slas = await tx
    .insert(schema.sla)
    .values(SEED_SLAS.map(({ name }) => ({ name })))
    .returning({ id: schema.sla.id, name: schema.sla.name });
  const idOf = new Map(slas.map(({ id, name }) => [name, id]));
  await tx.insert(schema.slaTarget).values(
    SEED_SLAS.flatMap(({ name, targets }) =>
      targets.map(({ type, counting, response, resolution }) => ({
        slaId: defined(idOf.get(name), 'the seeded SLA'),
        requestTypeKey: type,
        counting,
        responseMinutes: response,
        resolutionMinutes: resolution,
      })),
    ),
  );
  const standard = defined(idOf.get('Standard'), 'the Standard SLA');
  // Given before the year of sample history began, so every request's history decides its deadlines.
  const givenAt = daysFromNow(-400);
  await tx.insert(schema.companySla).values([
    { companyId: companies.alpha, slaId: standard, createdAt: givenAt },
    {
      companyId: companies.beta,
      slaId: defined(idOf.get('Priority'), 'the Priority SLA'),
      createdAt: givenAt,
    },
    { companyId: companies.gamma, slaId: standard, createdAt: givenAt },
  ]);
  // Gamma is deactivated, as setCompanyActive would have recorded it.
  const [gamma] = await tx
    .select({ deactivatedAt: schema.company.deactivatedAt })
    .from(schema.company)
    .where(eq(schema.company.id, companies.gamma));
  await tx.insert(schema.companyInactivePeriod).values({
    companyId: companies.gamma,
    startedAt: defined(gamma?.deactivatedAt, 'when Gamma was deactivated'),
  });
  await tx.insert(schema.slaClosedDay).values([...SEED_CLOSED_DAYS]);
  // The sample requests' deadlines, worked out from their history as the app would have.
  const requests = await tx
    .select({ id: schema.request.id })
    .from(schema.request)
    .where(inArray(schema.request.companyId, [companies.alpha, companies.beta, companies.gamma]));
  for (const { id } of requests) {
    // eslint-disable-next-line no-await-in-loop -- One transaction: each request after the other.
    await syncDeadlines(tx, id);
  }
  // The misses the job would have noted as they happened: each line in its place in the history
  // (an ID from the moment it passed), so the job doesn't note them all now.
  const passed = await tx
    .select({
      id: schema.requestDeadline.id,
      requestId: schema.requestDeadline.requestId,
      kind: schema.requestDeadline.kind,
      passedAt: schema.requestDeadline.passedAt,
    })
    .from(schema.requestDeadline)
    .where(
      and(
        isNotNull(schema.requestDeadline.passedAt),
        lte(schema.requestDeadline.passedAt, sql`now()`),
        ne(schema.requestDeadline.state, 'ended'),
      ),
    );
  for (const { id, requestId, kind, passedAt } of passed) {
    const at = defined(passedAt, 'when the deadline passed');
    // eslint-disable-next-line no-await-in-loop -- Same.
    await tx.insert(schema.requestEntry).values({
      id: sql`uuidv7(${at.toISOString()}::timestamptz - clock_timestamp())`,
      requestId,
      kind: 'deadline',
      authorSide: 'staff',
      toValue: kind,
      createdAt: at,
    });
    // eslint-disable-next-line no-await-in-loop -- Same.
    await tx
      .update(schema.requestDeadline)
      .set({ missedNotedAt: at })
      .where(eq(schema.requestDeadline.id, id));
  }
}

/**
 * Turns logging time on, rounded up to a quarter of an hour, as a staff Admin
 * would in Settings, and adds the sample time (decision 0066) and the sample
 * bundles of reserved hours, which Morgan Manager added (decision 0068).
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies.
 * @param staff - The staff, who logged the time.
 */
async function seedTime(
  tx: DatabaseTransaction,
  companies: SeededCompanies,
  staff: SeededStaff,
): Promise<void> {
  await writeSettings(tx, { 'hours.enabled': true, 'hours.rounding': SAMPLE_TIME_ROUNDING });
  await storeSampleTime(tx, staff, DEV_TIME_ZONE);
  await storeSampleBundles(tx, companies, staff.manager, DEV_TIME_ZONE);
  // Time that stays at Alpha from a request that was deleted for good (decision 0099).
  await storeDeletedRequestTime(tx, companies.alpha, staff.support, DEV_TIME_ZONE);
}

/** The sample tags (decision 0073), the same in every flavour of the seed. */
const SEED_TAGS = [
  { key: 'billing', name: 'Billing', tone: 'blue' },
  { key: 'onboarding', name: 'Onboarding', tone: 'green' },
  { key: 'urgent_fix', name: 'Urgent fix', tone: 'red' },
] as const satisfies readonly (typeof schema.tag.$inferInsert)[];

/** Which sample requests (by title, the same in every flavour) have which sample tags. */
const SEED_REQUEST_TAGS: Readonly<Record<string, readonly (typeof SEED_TAGS)[number]['key'][]>> = {
  'Export invoices as CSV': ['billing'],
  'Wrong address on invoices': ['billing'],
  'New colleague needs access to the shared mailbox': ['onboarding'],
  'Checkout shows an error after paying': ['billing', 'urgent_fix'],
  'The newsletter sign-up form is broken': ['urgent_fix'],
};

/**
 * Adds the sample tags, as a staff Admin would in Settings, and puts them on
 * a few sample requests. The request's history gets no line for them: it's
 * read in ID order, and the sample requests' entries got their IDs before
 * these.
 *
 * @param tx - The seed's transaction.
 */
async function seedTags(tx: DatabaseTransaction): Promise<void> {
  const tags = await tx
    .insert(schema.tag)
    .values([...SEED_TAGS])
    .returning({ id: schema.tag.id, key: schema.tag.key });
  const requests = await tx
    .select({ id: schema.request.id, title: schema.request.title })
    .from(schema.request)
    .where(inArray(schema.request.title, Object.keys(SEED_REQUEST_TAGS)));
  const tagIds = new Map(tags.map(({ id, key }) => [key, id]));
  const rows = requests.flatMap(({ id, title }) =>
    (SEED_REQUEST_TAGS[title] ?? []).map((key) => ({
      requestId: id,
      tagId: defined(tagIds.get(key), `the ${key} tag`),
    })),
  );
  if (rows.length > 0) {
    await tx.insert(schema.requestTag).values(rows);
  }
}

/**
 * Adds a fifth company that's to be deleted for good (decision 0104): deactivated, with one
 * request the staff raised for it, and its deletion planned by the staff Admin `admin`, due in
 * 12 days, so the notice on its pages and a `planned_deletion` row with a company exist. It has
 * no members, so no account would go with it. Runs after every other sample request, since its
 * request takes the next number.
 *
 * @param tx - The seed's transaction.
 * @param staff - The staff.
 * @param names - The names of the seeded data.
 */
async function seedCompanyDeletion(
  tx: DatabaseTransaction,
  staff: SeededStaff,
  names: SeedNames,
): Promise<void> {
  const { name, slug } = names.companies.epsilon;
  const companyId = await addCompany(tx, name, slug, true);
  // As setCompanyActive would have recorded it.
  const [deactivated] = await tx
    .select({ deactivatedAt: schema.company.deactivatedAt })
    .from(schema.company)
    .where(eq(schema.company.id, companyId));
  await tx.insert(schema.companyInactivePeriod).values({
    companyId,
    startedAt: defined(deactivated?.deactivatedAt, 'when it was deactivated'),
  });
  const [last] = await tx.select({ number: max(schema.request.number) }).from(schema.request);
  await storeRequests(
    tx,
    [
      {
        companyId,
        title: 'Close our hosting at the end of the month',
        description: 'They’re moving to another host. Take the site offline on the last day.',
        type: 'support',
        priority: 'normal',
        raisedBy: { id: staff.manager, side: 'staff' },
        at: daysFromNow(-9),
      },
    ],
    (last?.number ?? 0) + 1,
  );
  const dueAt = daysFromNow(12);
  const plannedAt = new Date(dueAt.getTime() - DELETION_WAIT_DAYS * DAY);
  await tx
    .insert(schema.plannedDeletion)
    .values({ companyId, dueAt, plannedBy: staff.admin, createdAt: plannedAt });
  await tx.insert(schema.auditEvent).values({
    action: 'company_deletion_planned',
    actorUserId: staff.admin,
    companyId,
    details: { name, deleteAccounts: false },
    at: plannedAt,
  });
}

/**
 * Adds the sample app a staff Admin registered (decision 0086), "Adiutor
 * Sync", runs on a server and connected by Avery Alpha for 90 days, so
 * Settings › Integrations, its page and the Security page have something to
 * show. Its secret is made here and forgotten: nothing can use it. Beside it,
 * an app of Alpha's own that two people there connected, and one only the
 * staff can connect (decision 0106).
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies.
 * @param people - The people.
 * @param names - The seeded names, whose domain the app's address is on.
 */
async function seedApps(
  tx: DatabaseTransaction,
  companies: SeededCompanies,
  people: SeededPeople,
  names: SeedNames,
): Promise<void> {
  const secret = `${OAUTH_CLIENT_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
  const apps = await tx
    .insert(schema.oauthApp)
    .values({
      name: 'Adiutor Sync',
      kind: 'confidential',
      scopes: ['read', 'write'],
      redirectUris: [`https://sync.${names.domain}/callback`],
      secretHash: createHash('sha256').update(secret, 'utf8').digest('hex'),
      secretStart: secret.slice(0, OAUTH_SECRET_START_LENGTH),
      createdBy: people.admin,
      createdAt: daysFromNow(-30),
    })
    .returning({ id: schema.oauthApp.id });
  await tx.insert(schema.oauthGrant).values({
    appId: firstRow(apps, 'the app').id,
    userId: people.alphaAdmin,
    scopes: ['read', 'write'],
    createdAt: daysFromNow(-12),
    expiresAt: daysFromNow(78),
    lastUsedAt: daysFromNow(-1),
    // Allowed with a second step, as Alpha's Admin must have one.
    mfaVerified: true,
    mfaMethod: 'authenticator',
  });

  // Alpha's own app (decision 0106), on a device, and one only the staff can connect.
  const own = await tx
    .insert(schema.oauthApp)
    .values([
      {
        name: 'Alpha Desk Tool',
        kind: 'public' as const,
        audience: 'company' as const,
        companyId: companies.alpha,
        scopes: ['read' as const, 'write' as const],
        redirectUris: ['http://127.0.0.1/callback'],
        createdBy: people.alphaAdmin,
        createdAt: daysFromNow(-20),
      },
      {
        name: 'Adiutor Shift Board',
        kind: 'public' as const,
        audience: 'staff' as const,
        scopes: ['read' as const],
        redirectUris: ['http://127.0.0.1/callback'],
        createdBy: people.admin,
        createdAt: daysFromNow(-15),
      },
    ])
    .returning({ id: schema.oauthApp.id });
  await tx.insert(schema.oauthGrant).values([
    {
      appId: firstRow(own, "Alpha's app").id,
      userId: people.alphaClient,
      scopes: ['read', 'write'],
      createdAt: daysFromNow(-9),
      lastUsedAt: daysFromNow(-1),
    },
    {
      appId: firstRow(own, "Alpha's app").id,
      userId: people.alphaAdmin,
      scopes: ['read'],
      createdAt: daysFromNow(-18),
      expiresAt: daysFromNow(12),
      lastUsedAt: daysFromNow(-3),
      mfaVerified: true,
      mfaMethod: 'authenticator',
    },
  ]);
}

/** The sample custom fields (decision 0078), the same in every flavour of the seed. */
const SEED_FIELDS = [
  {
    key: 'order_number',
    name: 'Order number',
    description: 'The order this is about, if any.',
    kind: 'short_text',
    filledBy: 'company',
    required: true,
    position: 1,
  },
  {
    key: 'environment',
    name: 'Environment',
    description: 'Where it happens.',
    kind: 'choice',
    filledBy: 'company',
    position: 2,
  },
  {
    key: 'root_cause',
    name: 'Root cause',
    description: 'What the staff found was behind it.',
    kind: 'long_text',
    filledBy: 'staff',
    placement: 'card',
    position: 3,
  },
] as const satisfies readonly (typeof schema.requestField.$inferInsert)[];

/** The options of the sample choice field "Environment". */
const SEED_ENVIRONMENTS = [
  { key: 'production', name: 'Production', position: 1 },
  { key: 'staging', name: 'Staging', position: 2 },
] as const;

/**
 * What a few sample requests (by title, the same in every flavour) hold for
 * the sample fields: a text for a text field, an option's key for
 * "Environment".
 */
const SEED_FIELD_VALUES: Readonly<
  Record<string, Partial<Record<(typeof SEED_FIELDS)[number]['key'], string>>>
> = {
  'Checkout shows an error after paying': {
    order_number: '4500012345',
    environment: 'production',
    root_cause:
      'The payment provider renewed its certificate, and the shop still trusted the old one.\nThe shop now trusts the new one.',
  },
  'Wrong address on invoices': { order_number: '4500012288', environment: 'production' },
  'Set up a test site': { environment: 'staging' },
  'The newsletter sign-up form is broken': { environment: 'production' },
};

/**
 * Adds the sample custom fields, as a staff Admin would in Settings, and
 * fills them in on a few sample requests, without lines in their history:
 * as if they were filled in when the requests were raised.
 *
 * @param tx - The seed's transaction.
 */
async function seedFields(tx: DatabaseTransaction): Promise<void> {
  const fields = await tx
    .insert(schema.requestField)
    .values([...SEED_FIELDS])
    .returning({ id: schema.requestField.id, key: schema.requestField.key });
  const fieldIds = new Map(fields.map(({ id, key }) => [key, id]));
  const environment = defined(fieldIds.get('environment'), 'the environment field');
  const options = await tx
    .insert(schema.requestFieldOption)
    .values(SEED_ENVIRONMENTS.map((option) => ({ ...option, fieldId: environment })))
    .returning({ id: schema.requestFieldOption.id, key: schema.requestFieldOption.key });
  const optionIds = new Map(options.map(({ id, key }) => [key, id]));
  const requests = await tx
    .select({ id: schema.request.id, title: schema.request.title })
    .from(schema.request)
    .where(inArray(schema.request.title, Object.keys(SEED_FIELD_VALUES)));
  const filled = requests.flatMap(({ id, title }) =>
    Object.entries(SEED_FIELD_VALUES[title] ?? {}).map(([key, value]) => ({
      requestId: id,
      fieldId: defined(fieldIds.get(key), `the ${key} field`),
      key,
      value,
    })),
  );
  const texts = filled.filter(({ key }) => key !== 'environment');
  if (texts.length > 0) {
    await tx
      .insert(schema.requestFieldValue)
      .values(
        texts.map(({ requestId, fieldId, value }) => ({ requestId, fieldId, textValue: value })),
      );
  }
  const choices = filled.filter(({ key }) => key === 'environment');
  if (choices.length > 0) {
    await tx.insert(schema.requestFieldChoice).values(
      choices.map(({ requestId, fieldId, value }) => ({
        requestId,
        fieldId,
        optionId: defined(optionIds.get(value), `the ${value} option`),
      })),
    );
  }
}

/**
 * Attaches the sample files once the data is saved, in the storage
 * attachments go to now. A failing storage doesn't undo the seeding: the
 * files can be added later with `pnpm db:seed:attachments`.
 *
 * @param names - The names of the seeded data.
 */
async function attachSamples(names: SeedNames): Promise<void> {
  const storage = await activeStorage(db);
  if (!storage) {
    console.info(noStorageMessage(env));
    return;
  }
  try {
    const summary = await attachSampleFiles(db, storage, names);
    for (const line of summaryLines(summary)) {
      console.info(line);
    }
    if (storage.driver === 'local' && storageFromEnvironment(env).state === 'unset') {
      console.info(`They're kept in ${seedAttachmentsDir(names)}.`);
    }
  } catch (error) {
    console.warn(
      'Seeded, but storing the sample attachments failed. Run pnpm db:seed:attachments to try again.',
      error,
    );
  }
}

/**
 * Makes the two copies of Alpha's data (decisions 0102 and 0103), its own and
 * the staff's, as its Admin and the staff Admin `admin` would have asked for
 * them and the `company-copy` job makes them, step by step. Their steps queue the next one and the email;
 * those are taken out again, so the first tick has nothing to do for them.
 * Made after the sample files, which they hold.
 *
 * @param names - The names of the seeded data.
 */
async function seedCompanyCopy(names: SeedNames): Promise<void> {
  const [asked] = await db
    .select({ companyId: schema.membership.companyId, requestedBy: schema.membership.userId })
    .from(schema.membership)
    .innerJoin(schema.user, eq(schema.user.id, schema.membership.userId))
    .where(eq(schema.user.email, seedAddress(names, 'alpha.admin')));
  const { companyId } = defined(asked, 'Alpha’s Admin');
  const [staffAdmin] = await db
    .select({ requestedBy: schema.user.id })
    .from(schema.user)
    .where(eq(schema.user.email, seedAddress(names, 'admin')));
  const copies = [
    { kind: 'company' as const, ...defined(asked, 'Alpha’s Admin') },
    { kind: 'staff' as const, companyId, ...defined(staffAdmin, 'the staff Admin') },
  ];
  for (const values of copies) {
    const { id } = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One copy after the other.
      await db.insert(schema.companyCopy).values(values).returning({ id: schema.companyCopy.id }),
      'the copy',
    );
    let going = true;
    while (going) {
      // eslint-disable-next-line no-await-in-loop -- Each step goes on where the last one stopped.
      going = await makeCompanyCopy({ db, sendEmail, baseUrl: appUrl }, id);
    }
  }
  await db
    .delete(schema.queuedJob)
    .where(inArray(schema.queuedJob.kind, ['company-copy', 'company-copy-finished']));
}

/** An open invitation to email once the data is saved. */
type InvitationToEmail = Omit<InvitationEmailProps, 'appUrl' | 'validDays' | 'locale'> & {
  /** Who's invited. */
  to: string;
};

/** The invitations and invite links the seed added, as the steps after it need them. */
interface SeededInvites {
  /** A line for each link that can still be used, to print. */
  openLinks: string[];
  /** The open invitations, to email. */
  emails: InvitationToEmail[];
}

/**
 * Creates an invitation and returns its accept link. Open ones are also
 * noted to be emailed.
 *
 * @param tx - The seed's transaction.
 * @param invites - Where open ones are noted.
 * @param company - The company.
 * @param company.id - Its ID, or `null` for the staff.
 * @param company.name - Its name, for the email.
 * @param email - Who's invited.
 * @param role - The role they'll get.
 * @param inviter - Who sent it.
 * @param inviter.id - Their user ID.
 * @param inviter.name - Their name, for the email.
 * @param state - Open, open but expiring within a day (due for its reminder), expired or revoked.
 * @returns The accept link.
 */
async function addInvitation(
  tx: DatabaseTransaction,
  invites: SeededInvites,
  company: { id: string | null; name: string },
  email: string,
  role: Role,
  inviter: { id: string; name: string },
  state: 'open' | 'due' | 'expired' | 'revoked' = 'open',
): Promise<string> {
  const token = generateToken();
  await tx.insert(schema.invitation).values({
    companyId: company.id,
    email,
    role,
    invitedBy: inviter.id,
    tokenHash: hashToken(token),
    expiresAt: daysFromNow(
      { open: INVITATION_VALID_DAYS, due: 1, expired: -1, revoked: INVITATION_VALID_DAYS }[state],
    ),
    revokedAt: state === 'revoked' ? daysFromNow(-1) : null,
    // Due ones were sent so long ago that one day of their lifetime is left.
    createdAt: daysFromNow(state === 'due' ? 1 - INVITATION_VALID_DAYS : 0),
  });
  const url = `${appUrl}/invite/${token}`;
  if (state === 'open' || state === 'due') {
    invites.emails.push({
      to: email,
      companyName: company.name,
      target: 'company',
      inviterName: inviter.name,
      role,
      url,
    });
  }
  return url;
}

/**
 * Creates an invite link and returns it.
 *
 * @param tx - The seed's transaction.
 * @param createdBy - Who created it.
 * @param role - The role it gives.
 * @param state - Active, used, expired or revoked.
 * @param companyId - The company, or `null` for staff.
 * @param names - The names of the seeded data.
 * @returns The link.
 */
async function addInviteLink(
  tx: DatabaseTransaction,
  createdBy: string,
  role: Role,
  state: 'active' | 'used' | 'expired' | 'revoked',
  companyId: string | null,
  names: SeedNames,
): Promise<string> {
  const token = generateToken();
  await tx.insert(schema.inviteLink).values({
    companyId,
    role,
    createdBy,
    tokenHash: hashToken(token),
    expiresAt: daysFromNow(state === 'expired' ? -1 : 7),
    usedAt: state === 'used' ? daysFromNow(-1) : null,
    usedByEmail: state === 'used' ? seedAddress(names, 'linked') : null,
    revokedAt: state === 'revoked' ? daysFromNow(-1) : null,
  });
  return `${appUrl}/join/${token}`;
}

/**
 * Adds invitations in every state (open, due for its reminder, expired,
 * revoked; to Alpha, to the just-added Delta and to the staff) and invite
 * links in every state (Alpha's, and one to the staff).
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies.
 * @param people - The people.
 * @param names - The names of the seeded data.
 * @returns The links that still work, and the open invitations to email.
 */
async function seedInvites(
  tx: DatabaseTransaction,
  companies: SeededCompanies,
  people: SeededPeople,
  names: SeedNames,
): Promise<SeededInvites> {
  const { alpha, delta } = companies;
  const { admin, manager, alphaAdmin } = people;
  const invites: SeededInvites = { openLinks: [], emails: [] };
  const { openLinks } = invites;
  const alphaCompany = { id: alpha, name: names.companies.alpha.name };
  const alphaInviter = { id: alphaAdmin, name: 'Avery Alpha' };
  openLinks.push(
    `Invitation to Alpha as Client for ${seedAddress(names, 'newcomer')}: ${await addInvitation(tx, invites, alphaCompany, seedAddress(names, 'newcomer'), 'client', alphaInviter)}`,
    `Invitation to Delta as Admin for ${seedAddress(names, 'delta.admin')}: ${await addInvitation(tx, invites, { id: delta, name: names.companies.delta.name }, seedAddress(names, 'delta.admin'), 'admin', { id: manager, name: 'Morgan Manager' })}`,
    `Invitation to Alpha as Client for ${seedAddress(names, 'drifter')} (existing account): ${await addInvitation(tx, invites, alphaCompany, seedAddress(names, 'drifter'), 'client', alphaInviter)}`,
  );
  openLinks.push(
    `Invitation to Alpha as Watcher for ${seedAddress(names, 'soon')} (expires tomorrow; \`pnpm jobs:run\` reminds): ${await addInvitation(tx, invites, alphaCompany, seedAddress(names, 'soon'), 'watcher', alphaInviter, 'due')}`,
  );
  await addInvitation(
    tx,
    invites,
    alphaCompany,
    seedAddress(names, 'late'),
    'watcher',
    alphaInviter,
    'expired',
  );
  await addInvitation(
    tx,
    invites,
    alphaCompany,
    seedAddress(names, 'revoked'),
    'client',
    alphaInviter,
    'revoked',
  );
  openLinks.push(
    `Staff invitation as Support for ${seedAddress(names, 'newstaff')}: ${await addInvitation(tx, invites, { id: null, name: names.staff }, seedAddress(names, 'newstaff'), 'support', { id: admin, name: 'Alex Admin' })}`,
  );

  openLinks.push(
    `Invite link to Alpha as Watcher: ${await addInviteLink(tx, alphaAdmin, 'watcher', 'active', alpha, names)}`,
    `Staff invite link as Finance: ${await addInviteLink(tx, admin, 'finance', 'active', null, names)}`,
  );
  await addInviteLink(tx, alphaAdmin, 'client', 'used', alpha, names);
  await addInviteLink(tx, alphaAdmin, 'client', 'expired', alpha, names);
  await addInviteLink(tx, alphaAdmin, 'watcher', 'revoked', alpha, names);
  return invites;
}

/**
 * Emails the open invitations like the app would. A failing mail server
 * doesn't undo the seeding.
 *
 * @param emails - The open invitations.
 */
async function emailInvitations(emails: readonly InvitationToEmail[]): Promise<void> {
  try {
    await Promise.all(
      emails.map(async ({ to, ...props }) =>
        sendEmail(
          // In English (US), the language seeded invitations have (`invitation.locale`'s default).
          await invitationEmail(to, {
            ...props,
            appUrl,
            locale: DEFAULT_LOCALE,
            validDays: INVITATION_VALID_DAYS,
          }),
        ),
      ),
    );
    console.info(`Emailed ${emails.length} open invitations (see Mailpit).`);
  } catch (error) {
    console.warn('Seeded, but emailing the invitations failed. Is Mailpit running?', error);
  }
}

/**
 * Tells the developer how to sign in: where, the password, the
 * authenticator setup keys and backup codes, and the links that still work.
 *
 * @param adminMail - The developer's own Admin, if one was added.
 * @param openLinks - A line for each link that can still be used.
 * @param names - The names of the seeded data.
 */
function printSignInHelp(
  adminMail: string | null,
  openLinks: readonly string[],
  names: SeedNames,
): void {
  console.info(`Seeded the database. Sign in at ${appUrl}/auth; emails arrive in Mailpit.`);
  if (adminMail) {
    console.info(
      `Your staff Admin ${adminMail} has no password: sign in with an email link, or with GitHub, Google or Microsoft using that verified address.`,
    );
  }
  console.info(
    `Password of the accounts that have one: see SEED_PASSWORD in scripts/seed-names.ts.`,
  );
  console.info(
    `\nAuthenticator setup key for ${seedAddress(names, 'admin')}: ${toSetupKey(ADMIN_TOTP_SECRET)}`,
  );
  console.info(`Backup codes for ${seedAddress(names, 'admin')}: ${ADMIN_BACKUP_CODES.join(', ')}`);
  console.info(
    `Authenticator setup key for ${seedAddress(names, 'manager')}: ${toSetupKey(MANAGER_TOTP_SECRET)}`,
  );
  console.info(
    `Authenticator setup key for ${seedAddress(names, 'alpha.admin')}: ${toSetupKey(ALPHA_ADMIN_TOTP_SECRET)}`,
  );
  console.info(`\nLinks that still work:\n${openLinks.map((line) => `- ${line}`).join('\n')}`);
}

/**
 * Seeds the database: checks the options, then empties it and writes every
 * step in one transaction, then attaches the sample files, emails the open
 * invitations (the docs flavour's only into an outbox) and prints how to
 * sign in.
 *
 * @returns The process exit code.
 */
async function main(): Promise<number> {
  // Every check runs before anything is written.
  const options = readOptions();
  if (!options) {
    return 1;
  }
  // Encrypt the way the app will decrypt, including rotated secrets.
  const encryptionSecret = encryptionKey(
    env.BETTER_AUTH_SECRET,
    parseAuthSecrets(env.BETTER_AUTH_SECRETS),
  );
  const passwordHash = await hashPassword(SEED_PASSWORD);

  const { names } = options;
  const invites = await db.transaction(async (tx) => {
    await emptyDatabase(tx);
    const seeding: Seeding = { tx, names, passwordHash, encryptionSecret };
    const companies = await seedSetup(tx, names);
    const staff = await seedStaff(seeding, options.adminMail);
    const people = { ...staff, ...(await seedMembers(seeding, companies, staff)) };
    await seedHistory(tx, companies, people, names);
    await seedAttachmentStorage(tx, names);
    await seedSlas(tx, companies);
    await seedTime(tx, companies, staff);
    await seedTags(tx);
    await seedFields(tx);
    await seedApps(tx, companies, people, names);
    await seedRequestExtras(tx, people, companies);
    await seedProjects(tx, people, companies, names);
    await seedCompanyDeletion(tx, staff, names);
    return seedInvites(tx, companies, people, names);
  });

  await attachSamples(names);
  await seedCompanyCopy(names);
  // The docs flavour's addresses are on adiutor.dev, a domain that receives mail, unlike
  // adiutor.test: its invitations are only emailed into an outbox (the screenshots' run has one).
  if (names === DOCS_SEED_NAMES && !env.EMAIL_OUTBOX_DIR) {
    console.info(
      "Didn't email the invitations: the docs flavour's addresses are on adiutor.dev, which receives mail. Their links are below.",
    );
  } else {
    await emailInvitations(invites.emails);
  }
  printSignInHelp(options.adminMail, invites.openLinks, names);
  return 0;
}

runScript(main);
