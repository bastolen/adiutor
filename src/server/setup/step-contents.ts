/**
 * @file Whether anything in a step of the guided setup that can be skipped is
 * set (decision 0097). It decides whether the step's button says "Skip for
 * now" or "Continue", and whether the step is stored as skipped or done, so
 * the two never disagree. What the server's environment sets counts too:
 * there's nothing left to choose then.
 *
 * Each step asks the database for one yes or no, whatever the installation
 * holds by now: the steps can be opened again years later.
 */
import { and, exists, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';

import type { Database } from '@/db';
import {
  brandImage,
  company,
  invitation,
  inviteLink,
  oauthApp,
  requestField,
  savedReply,
  sla,
  slaClosedDay,
  tag,
  user,
  webhook,
} from '@/db/schema';
import { env } from '@/lib/env';
import type { OptionalStepKey } from '@/lib/setup';
import { type StorageEnvironment, storageFromEnvironment } from '@/lib/storage';

import { assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { loadSignInProviders } from '../auth/providers';
import type { ServiceContext } from '../context';
import { activeReplyAddress, type IncomingMailEnvironment } from '../incoming-mail';
import { areRequestTypesAsBuiltIn } from '../requests';
import { readSettings, type SettingKey, SETTINGS } from '../settings';
import type { SmtpEnvironment } from '../smtp';

/** What of the server's environment the steps' settings can come from. */
export type SetupEnvironment = SmtpEnvironment & IncomingMailEnvironment & StorageEnvironment;

/** What a step's check looks at. */
interface Looking {
  /** The database. */
  db: Database;
  /** Who looks: the person the People step already has. */
  actorId: string;
  /** The server's environment. */
  environment: SetupEnvironment;
}

/**
 * Whether any of these settings has another value than the one it starts with.
 *
 * @param db - Database client.
 * @param keys - The settings.
 * @returns Whether one does.
 */
async function isAnyChanged(db: Database, keys: readonly SettingKey[]): Promise<boolean> {
  const settings = await readSettings(db, keys);
  return keys.some(
    (key) => JSON.stringify(settings[key]) !== JSON.stringify(SETTINGS[key].fallback),
  );
}

/**
 * Whether the database holds any of these rows.
 *
 * @param db - Database client.
 * @param rows - Conditions, each on rows that exist (`exists`).
 * @returns Whether one of them holds.
 */
async function isAnyThere(db: Database, rows: readonly SQL[]): Promise<boolean> {
  const { rows: found } = await db.execute<{ there: boolean }>(sql`select ${or(...rows)} as there`);
  return found[0]?.there === true;
}

/** Any row of a table: only whether there is one matters. */
const ANY = { any: sql`1` };

/**
 * A mail server, a mailbox for replies, or a provider to sign in with.
 *
 * @param looking - The database, who looks and the server's environment.
 * @returns Whether there is.
 */
async function hasEmail(looking: Looking): Promise<boolean> {
  const { db, environment } = looking;
  const [mailServer, replyAddress, providers] = await Promise.all([
    isAnyChanged(db, ['email.smtp']),
    activeReplyAddress(db, environment),
    loadSignInProviders(db),
  ]);
  return (
    Boolean(environment.SMTP_URL) || mailServer || replyAddress !== null || providers.length > 0
  );
}

/**
 * A colour, one mode for every page, a logo or an icon.
 *
 * @param looking - The database, who looks and the server's environment.
 * @returns Whether there is.
 */
async function hasBranding(looking: Looking): Promise<boolean> {
  const { db } = looking;
  const [settings, images] = await Promise.all([
    isAnyChanged(db, ['brand.accent', 'brand.accent_dark', 'brand.tint', 'brand.forced_theme']),
    isAnyThere(db, [exists(db.select(ANY).from(brandImage))]),
  ]);
  return settings || images;
}

/**
 * Anything on the step's two cards: requests with projects, and attachments.
 *
 * @param looking - The database, who looks and the server's environment.
 * @returns Whether there is.
 */
async function hasRequestSettings(looking: Looking): Promise<boolean> {
  const { db, environment } = looking;
  return (
    storageFromEnvironment(environment).state === 'set' ||
    isAnyChanged(db, [
      'requests.prefix',
      'requests.email_type',
      'hours.enabled',
      'hours.rounding',
      'hours.low_minutes',
      'hours.email_low',
      'hours.email_used_up',
      'hours.email_expiring',
      'hours.email_added',
      'ratings.enabled',
      'projects.enabled',
      'attachments.enabled',
      'attachments.storage',
      'attachments.max_file_mb',
    ])
  );
}

/**
 * Anything in the step's lists, archived too, changed business hours, or the API on.
 *
 * @param looking - The database, who looks and the server's environment.
 * @returns Whether there is.
 */
async function hasExtras(looking: Looking): Promise<boolean> {
  const { db } = looking;
  const [settings, typesAsBuiltIn, rows] = await Promise.all([
    isAnyChanged(db, ['slas.business_hours', 'api.enabled']),
    areRequestTypesAsBuiltIn(db),
    isAnyThere(db, [
      exists(db.select(ANY).from(requestField)),
      exists(db.select(ANY).from(tag)),
      exists(db.select(ANY).from(savedReply).where(isNull(savedReply.ownerUserId))),
      exists(db.select(ANY).from(sla)),
      exists(db.select(ANY).from(slaClosedDay)),
      exists(db.select(ANY).from(webhook)),
      exists(db.select(ANY).from(oauthApp).where(isNull(oauthApp.removedAt))),
    ]),
  ]);
  return settings || !typesAsBuiltIn || rows;
}

/**
 * Someone else on the staff, an invitation or invite link that was neither used nor withdrawn (an
 * expired one too: inviting was done, and Settings still lists the invitation), or a company.
 *
 * @param looking - The database, who looks and the server's environment.
 * @returns Whether there is.
 */
function hasPeople(looking: Looking): Promise<boolean> {
  const { db, actorId } = looking;
  return isAnyThere(db, [
    exists(
      db
        .select(ANY)
        .from(user)
        .where(and(isNotNull(user.platformRole), ne(user.id, actorId))),
    ),
    exists(
      db
        .select(ANY)
        .from(invitation)
        .where(
          and(
            isNull(invitation.companyId),
            isNull(invitation.acceptedAt),
            isNull(invitation.revokedAt),
          ),
        ),
    ),
    exists(
      db
        .select(ANY)
        .from(inviteLink)
        .where(
          and(
            isNull(inviteLink.companyId),
            isNull(inviteLink.usedAt),
            isNull(inviteLink.revokedAt),
          ),
        ),
    ),
    exists(db.select(ANY).from(company)),
  ]);
}

/** Per step that can be skipped, whether anything in it is set. */
const CONTENTS: Record<OptionalStepKey, (looking: Looking) => Promise<boolean>> = {
  email: hasEmail,
  branding: hasBranding,
  requests: hasRequestSettings,
  extras: hasExtras,
  people: hasPeople,
};

/**
 * Whether anything in a step that can be skipped is set.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param step - The step.
 * @param environment - The server's environment.
 * @returns Whether something is.
 * @throws {ServiceError} `forbidden`.
 */
export default async function isSetupStepSet(
  ctx: ServiceContext,
  actor: Actor,
  step: OptionalStepKey,
  environment: SetupEnvironment = env,
): Promise<boolean> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return CONTENTS[step]({ db: ctx.db, actorId: actor.id, environment });
}
