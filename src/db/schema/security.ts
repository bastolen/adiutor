/**
 * @file Drizzle schema for the audit log, sign-in errors, other errors in
 * the app, the app's own rate limits and staff signed in as users.
 */
import { index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import type { AuditAction } from '../../lib/audit-actions';
import { session, user } from './auth';
import { createdAt, id, oneOf, timestampTz } from './columns';
import { company } from './companies';

/**
 * The audit log: who did what, when and from where. References are cleared
 * (not cascaded) when a user or company is deleted, so the history stays;
 * `details` keeps names and emails for that.
 */
export const auditEvent = pgTable(
  'audit_event',
  {
    id: id(),
    at: timestampTz('at').defaultNow().notNull(),
    /** What happened; see `src/lib/audit-actions.ts`. */
    action: text('action').$type<AuditAction>().notNull(),
    /** Who did it (`null` for the system or a signed-out visitor). */
    actorUserId: uuid('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Whose account it was about, if any. */
    targetUserId: uuid('target_user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Which company it was about, if any. */
    companyId: uuid('company_id').references(() => company.id, { onDelete: 'set null' }),
    /**
     * The company's name, written only when the company is deleted for good
     * (decision 0104), so the log still says which one it was.
     */
    companyName: text('company_name'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    /** Extra facts, e.g. the role before and after, or the email at the time. */
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    index('audit_event_at_idx').on(table.at),
    // A user's newest events by or about them are the end of these ranges: read backwards, no sort
    // (the user page's activity, and the Account page's, `src/server/audit.ts`).
    index('audit_event_actor_idx').on(table.actorUserId, table.at, table.id),
    index('audit_event_target_idx').on(table.targetUserId, table.at, table.id),
    index('audit_event_company_idx').on(table.companyId),
  ],
);

/**
 * Sign-in errors that ended on the error page (`/sign-in-error`), for
 * admins: the page shows the reference, which they look up here or in the
 * server log. Rows are deleted after 7 days (the `retention` job in
 * `src/server/jobs`).
 */
export const signInError = pgTable(
  'sign_in_error',
  {
    id: id(),
    /** The short reference shown on the page, e.g. `7KQ2-M9XD`. */
    reference: text('reference').notNull(),
    /** Better Auth's error code, e.g. `state_mismatch`. */
    code: text('code').notNull(),
    /** Better Auth's description of the error, if it gave one (shortened). */
    description: text('description'),
    /** Who was signed in when it happened, if anyone. */
    userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('sign_in_error_reference_idx').on(table.reference),
    index('sign_in_error_user_idx').on(table.userId),
    index('sign_in_error_created_at_idx').on(table.createdAt),
  ],
);

/**
 * Where an error in the app can happen: on the server, in the browser, or in
 * a background job (its name is the error's `route_path`).
 */
const APP_ERROR_SOURCES = ['server', 'browser', 'job'] as const;

/** Where an error in the app happened (see {@link APP_ERROR_SOURCES}). */
export type AppErrorSource = (typeof APP_ERROR_SOURCES)[number];

/**
 * What the server can be doing when an error happens, as Next.js reports it
 * to `onRequestError`: rendering a page (`render`), running a server action
 * (`action`), a route handler (`route`) or the proxy (`proxy`).
 */
const APP_ERROR_ROUTE_TYPES = ['render', 'action', 'route', 'proxy'] as const;

/** What the server was doing when an error happened (see {@link APP_ERROR_ROUTE_TYPES}). */
export type AppErrorRouteType = (typeof APP_ERROR_ROUTE_TYPES)[number];

/**
 * Unexpected errors in the app (pages, server actions, route handlers, and
 * pages that failed in the browser), for admins: the error page shows the
 * reference, which they look up here or in the server log. Recorded by
 * `recordAppError` (`src/server/app-errors.ts`); rows are deleted after 7
 * days (the `retention` job in `src/server/jobs`).
 */
export const appError = pgTable(
  'app_error',
  {
    id: id(),
    /**
     * The reference shown on the error page, e.g. `7KQ2-M9XD`. Taken from
     * the digest, so the same error happening again is stored again under
     * the same reference: references aren't unique.
     */
    reference: text('reference').notNull(),
    /** Next's digest of the error, if it has one (errors from the server do). */
    digest: text('digest'),
    /** Where it happened. */
    source: text('source').$type<AppErrorSource>().notNull(),
    /** What the server was doing (server errors only). */
    routeType: text('route_type').$type<AppErrorRouteType>(),
    /**
     * The route's file path, e.g. `/(app)/companies/[companyId]/page` (server
     * errors), or the job's name, e.g. `retention` (job errors).
     */
    routePath: text('route_path'),
    /** The page's path, without its query string and with secret tokens taken out. */
    path: text('path'),
    /** The error's class name, e.g. `TypeError`. */
    name: text('name'),
    /**
     * The error's message, without database values, shortened (a cut one
     * ends with `…`). For a failed query, the reason Postgres or the driver
     * gave, e.g. `column "parent_id" does not exist`.
     */
    message: text('message'),
    /** A failed query's code: Postgres's SQL state, e.g. `42703`, or the driver's, e.g. `ECONNREFUSED`. */
    code: text('code'),
    /** A failed query's SQL, with `$1`, `$2`, … where its values went (never the values), shortened. */
    query: text('query'),
    /**
     * Where in the code it happened: the frames of the error's stack (server
     * and job errors only), without its message, with paths relative to the
     * app's folder, shortened to whole frames.
     */
    stack: text('stack'),
    /** Who was signed in when it happened, if anyone. */
    userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    index('app_error_reference_idx').on(table.reference),
    index('app_error_user_idx').on(table.userId),
    index('app_error_created_at_idx').on(table.createdAt),
    oneOf('app_error_source_valid', table.source, APP_ERROR_SOURCES),
    oneOf('app_error_route_type_valid', table.routeType, APP_ERROR_ROUTE_TYPES),
  ],
);

/**
 * Fixed-window counters for the app's own rate limits (sending invitations,
 * claiming invite links, step-up codes). One row per key; the window
 * restarts once `reset_at` has passed.
 */
export const rateLimitBucket = pgTable(
  'rate_limit_bucket',
  {
    id: id(),
    /** What's limited, e.g. `invite:user:<id>`. */
    key: text('key').notNull(),
    count: integer('count').notNull(),
    resetAt: timestampTz('reset_at').notNull(),
  },
  (table) => [
    uniqueIndex('rate_limit_bucket_key_idx').on(table.key),
    index('rate_limit_bucket_reset_idx').on(table.resetAt),
  ],
);

/**
 * A staff member signed in as a user ("Sign in as", see
 * docs/decisions/0017-staff-sign-in-as-users.md): their own session, marked
 * as acting as that user until `expires_at`. A row lives only while it lasts;
 * the audit log keeps the history (`impersonation_started` and
 * `impersonation_ended`). When the staff member's session goes (signing out,
 * being signed out, its end), `session_id` is cleared rather than the row
 * deleted, so the job that ends them still records how it ended
 * (`endFinishedImpersonations` in `src/server/auth/impersonation.ts`).
 */
export const impersonation = pgTable(
  'impersonation',
  {
    id: id(),
    /** The staff member's session that acts as the user, or `null` once that session is gone. */
    sessionId: uuid('session_id').references(() => session.id, { onDelete: 'set null' }),
    /** The staff member who signed in as the user. */
    staffUserId: uuid('staff_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** The user they signed in as. */
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Why, if the staff member said (at most `IMPERSONATION_REASON_MAX_LENGTH` characters). */
    reason: text('reason'),
    /** The page of the app to go back to afterwards, e.g. the user's page. */
    returnTo: text('return_to').notNull(),
    startedAt: timestampTz('started_at').defaultNow().notNull(),
    /** When it ends by itself, `IMPERSONATION_MINUTES` after it started. */
    expiresAt: timestampTz('expires_at').notNull(),
  },
  (table) => [
    // One at a time per session; a cleared session (`null`) doesn't count.
    uniqueIndex('impersonation_session_idx').on(table.sessionId),
    index('impersonation_staff_user_idx').on(table.staffUserId),
    index('impersonation_user_idx').on(table.userId),
    index('impersonation_expires_at_idx').on(table.expiresAt),
  ],
);
