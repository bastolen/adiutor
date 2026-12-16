/**
 * @file Who gets the emails about a company's reserved hours (decision
 * 0071): the company's Admins, who read its reserved hours (`hours:view` in
 * it), unless they turned them off (`user.hours_emails`), and the staff who
 * keep reserved hours (`hours:manage`), once they turned them on for
 * themselves (`user.staff_hours_emails`). Deactivated accounts get none.
 * Someone who is both chooses as staff, and gets only the staff's emails, so
 * the one switch on their account decides. The `reserved-hours` job asks
 * this when it queues the emails, and each email asks again when it's sent.
 */
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { membership, user } from '@/db/schema';
import { getGlobalPermissions, getPermissions } from '@/lib/authz/permissions';
import {
  COMPANY_ROLES,
  type CompanyRole,
  PLATFORM_ROLES,
  type PlatformRole,
} from '@/lib/authz/roles';
import type { HoursNoticeAudience } from '@/lib/hours';

/** The staff roles that keep reserved hours (`hours:manage`), whose members may choose these emails. */
const KEEPER_ROLES = PLATFORM_ROLES.filter((platformRole) =>
  getGlobalPermissions({ platformRole }).has('hours:manage'),
);

/** The company roles that read their company's reserved hours (`hours:view`): its Admins. */
const READER_ROLES = COMPANY_ROLES.filter((companyRole) =>
  getPermissions({ platformRole: null, companyRole, company: { deactivated: false } }).has(
    'hours:view',
  ),
);

/**
 * Whether a staff role keeps reserved hours, so its members may choose the
 * emails about every company's.
 *
 * @param platformRole - The staff role, or `null` for none.
 * @returns Whether it does.
 */
export function keepsReservedHours(platformRole: PlatformRole | null): boolean {
  return platformRole !== null && KEEPER_ROLES.includes(platformRole);
}

/**
 * Whether a company role reads its company's reserved hours, so its members
 * get the emails about them.
 *
 * @param companyRole - The role in the company.
 * @returns Whether it does.
 */
export function readsCompanyHours(companyRole: CompanyRole): boolean {
  return READER_ROLES.includes(companyRole);
}

/** Someone to tell about a company's reserved hours, and as whom. */
export interface HoursNoticeRecipient {
  /** Their user ID. */
  recipientId: string;
  /** Whether they're told as one of the company's Admins or as staff. */
  audience: HoursNoticeAudience;
}

/**
 * Lists who to tell about a company's reserved hours now: the staff who keep
 * them and chose these emails, then the company's Admins who didn't turn
 * them off and don't keep them as staff. Its two reads run one after the
 * other, since the transaction that queues the emails runs one query at a
 * time.
 *
 * @param db - The database, or the transaction that queues the emails.
 * @param companyId - The company.
 * @param except - Someone not to tell, such as the staff member who added the bundle; `null` for none.
 * @returns The people, staff first, each by ID.
 */
export async function hoursNoticeRecipients(
  db: DatabaseOrTransaction,
  companyId: string,
  except: string | null,
): Promise<HoursNoticeRecipient[]> {
  const notExcepted = except === null ? undefined : ne(user.id, except);
  const staff = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        inArray(user.platformRole, KEEPER_ROLES),
        isNull(user.deactivatedAt),
        eq(user.staffHoursEmails, true),
        notExcepted,
      ),
    )
    .orderBy(asc(user.id));
  const admins = await db
    .select({ id: user.id, platformRole: user.platformRole })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(
      and(
        eq(membership.companyId, companyId),
        inArray(membership.role, READER_ROLES),
        isNull(user.deactivatedAt),
        eq(user.hoursEmails, true),
        notExcepted,
      ),
    )
    .orderBy(asc(user.id));
  return [
    ...staff.map(({ id }): HoursNoticeRecipient => ({ recipientId: id, audience: 'staff' })),
    ...admins
      .filter(({ platformRole }) => !keepsReservedHours(platformRole))
      .map(({ id }): HoursNoticeRecipient => ({ recipientId: id, audience: 'company' })),
  ];
}

/**
 * Whether someone is still to be told about a company's reserved hours as
 * they were when the email was queued, when it's sent: active, still in the
 * role (and, as a company's Admin, not keeping reserved hours as staff
 * meanwhile), and still choosing these emails.
 *
 * @param db - The database.
 * @param recipient - The person and as whom they were to be told.
 * @param companyId - The company.
 * @returns Their address and saved language, or `null` when they're no longer one to tell.
 */
export async function stillToTell(
  db: DatabaseOrTransaction,
  recipient: HoursNoticeRecipient,
  companyId: string,
): Promise<{ email: string; locale: string | null } | null> {
  const [found] = await db
    .select({
      email: user.email,
      locale: user.locale,
      platformRole: user.platformRole,
      deactivatedAt: user.deactivatedAt,
      hoursEmails: user.hoursEmails,
      staffHoursEmails: user.staffHoursEmails,
    })
    .from(user)
    .where(eq(user.id, recipient.recipientId));
  if (!found || found.deactivatedAt !== null) {
    return null;
  }
  if (recipient.audience === 'staff') {
    return keepsReservedHours(found.platformRole) && found.staffHoursEmails
      ? { email: found.email, locale: found.locale }
      : null;
  }
  if (!found.hoursEmails || keepsReservedHours(found.platformRole)) {
    return null;
  }
  const [member] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.companyId, companyId), eq(membership.userId, recipient.recipientId)));
  return member && readsCompanyHours(member.role)
    ? { email: found.email, locale: found.locale }
    : null;
}
