/**
 * @file The signed-in user's own choice about the emails about reserved
 * hours (decision 0071), on their account's Preferences page, while logging
 * time is on: for the staff who keep reserved hours (`hours:manage`), whether
 * they get them about every company (`user.staff_hours_emails`), off until
 * they turn it on; for the Admins of a company with a bundle, whether they
 * get them about their company (`user.hours_emails`), on unless they turn it
 * off. Someone who is both chooses as staff, and gets only the staff's
 * emails. The emails are checked against it when they're sent
 * (`readHoursNotice`). Not a security change: no audit event or notice.
 */
import { and, eq, exists, isNull } from 'drizzle-orm';

import { company, hoursBundle, membership, user } from '@/db/schema';
import type { HoursNoticeAudience } from '@/lib/hours';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError } from '../errors';
import { keepsReservedHours, readHoursSettings, readsCompanyHours } from '../hours';

/** The user's choice about the emails about reserved hours, for the account's card. */
export interface OwnHoursEmails {
  /** Whether they choose them as staff, about every company, or as a company's Admin. */
  audience: HoursNoticeAudience;
  /** Whether they get them. */
  on: boolean;
}

/**
 * Whether the user is the Admin of an active company that has a bundle of
 * reserved hours, so the emails about it are theirs to choose.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Whether they are.
 */
async function adminOfCompanyWithBundle(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const rows = await ctx.db
    .select({ role: membership.role })
    .from(membership)
    .innerJoin(company, eq(company.id, membership.companyId))
    .where(
      and(
        eq(membership.userId, actor.id),
        isNull(company.deactivatedAt),
        exists(
          ctx.db
            .select({ id: hoursBundle.id })
            .from(hoursBundle)
            .where(and(eq(hoursBundle.companyId, company.id), isNull(hoursBundle.removedAt))),
        ),
      ),
    );
  return rows.some(({ role }) => readsCompanyHours(role));
}

/**
 * The user's choice about the emails about reserved hours, for the account's
 * card.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Their choice, or `null` when it isn't theirs: logging time is off, or they neither keep
 *   reserved hours nor are the Admin of a company with a bundle.
 */
export async function ownHoursEmails(
  ctx: ServiceContext,
  actor: Actor,
): Promise<OwnHoursEmails | null> {
  const settings = await readHoursSettings(ctx.db);
  if (!settings.enabled) {
    return null;
  }
  let audience: HoursNoticeAudience;
  if (keepsReservedHours(actor.platformRole)) {
    audience = 'staff';
  } else if (await adminOfCompanyWithBundle(ctx, actor)) {
    audience = 'company';
  } else {
    return null;
  }
  const [found] = await ctx.db
    .select({ hoursEmails: user.hoursEmails, staffHoursEmails: user.staffHoursEmails })
    .from(user)
    .where(eq(user.id, actor.id));
  return {
    audience,
    on: audience === 'staff' ? found?.staffHoursEmails === true : found?.hoursEmails !== false,
  };
}

/**
 * Turns the emails about reserved hours on or off for the user's own account,
 * as staff or as a company's Admin, whichever is theirs. An email that waits
 * in the queue is checked when it's sent, so turning them off also stops
 * what's on its way.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param on - Whether they want them.
 * @returns What's set now.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as them, `forbidden`
 *   when the choice isn't theirs (see {@link ownHoursEmails}).
 */
export async function setOwnHoursEmails(
  ctx: ServiceContext,
  actor: Actor,
  on: boolean,
): Promise<boolean> {
  assertNotSignedInAs(actor);
  const choice = await ownHoursEmails(ctx, actor);
  if (choice === null) {
    throw forbiddenError();
  }
  await ctx.db
    .update(user)
    .set(choice.audience === 'staff' ? { staffHoursEmails: on } : { hoursEmails: on })
    .where(eq(user.id, actor.id));
  return on;
}
