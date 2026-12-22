/**
 * @file Companies: listing, registering, editing and (de)activating, and
 * whether someone gets the Companies section of the navigation.
 */
import { and, eq, ilike, isNull, or, sql } from 'drizzle-orm';

import { company, companyInactivePeriod, membership } from '@/db/schema';
import { COMPANY_ADMIN_ROLE } from '@/lib/authz/roles';
import { firstRow } from '@/lib/defined';
import type { Locale } from '@/lib/i18n/locales';
import type { InviteStatus } from '@/lib/invite-status';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { COMPANIES_TABLE, type CompanySort } from '@/lib/tables/tables';
import { companyNameSchema, emailSchema, slugSchema } from '@/lib/validation';

import {
  assertConfirmedForGrant,
  assertPermission,
  assertStillManages,
  type Company,
  getCompanyAccess,
  getGlobalPermissions,
  assertNotSignedInAs,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import { withMfaPromotion } from '../auth/mfa-promotion';
import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, ServiceError } from '../errors';
import assertLanguageOffered from '../offered-language';
import { orderTerms, paginate, textOrder } from '../pagination';
import { queueDeadlineSweep } from '../queue';
import { assertInviteSenderLimit } from '../rate-limit';
import containsPattern from '../search';
import { tidyTaskPeople } from '../tasks';
import { hasPlannedDeletion } from './company-deletion';
import { createSentInvitation, visibleStatus } from './invitations';

/**
 * The error for a URL name that's already taken.
 *
 * @returns The error.
 */
function slugTakenError(): ServiceError {
  return new ServiceError('conflict', 'errors.companies.slugTaken');
}

/** What {@link listCompanies} can be asked for: a search, and the table's sort and page. */
export interface ListCompaniesOptions extends Partial<TableState<CompanySort>> {
  /** Text to match against name or URL name. */
  search?: string;
}

/**
 * Lists the companies, for staff, one page at a time.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:view` (staff).
 * @param options - Search, sort and page (by default name A to Z, the first page).
 * @returns The page of companies.
 */
export async function listCompanies(
  ctx: ServiceContext,
  actor: Actor,
  options: ListCompaniesOptions = {},
): Promise<Paged<Company>> {
  assertPermission(getGlobalPermissions(actor), 'company:view');
  const { search = '', ...table } = options;
  const state = resolveTableState(COMPANIES_TABLE, table);
  const term = search.trim();
  const pattern = containsPattern(term);
  // A company whose deletion has started is "not found" for everyone (decision 0104).
  const where = and(
    isNull(company.deletionStartedAt),
    term ? or(ilike(company.name, pattern), ilike(company.slug, pattern)) : undefined,
  );
  const order =
    state.sort === 'added'
      ? orderTerms(state.dir, company.createdAt, company.id)
      : orderTerms(state.dir, textOrder(company.name), company.id);
  return paginate(
    state,
    () => ctx.db.$count(company, where),
    (limit, offset) =>
      ctx.db
        .select()
        .from(company)
        .where(where)
        .orderBy(...order)
        .limit(limit)
        .offset(offset),
  );
}

/**
 * Whether someone gets the Companies section (decision 0101), the menu's link
 * and the dashboard's tile: they see the companies (`company:view`), and may
 * register one (`company:create`) or there is one, deactivated ones too, as
 * the list shows them. It refuses no one; it only answers for the actor
 * themself.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether to show the section.
 */
export async function showsCompanies(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const permissions = getGlobalPermissions(actor);
  if (!permissions.has('company:view')) {
    return false;
  }
  if (permissions.has('company:create')) {
    return true;
  }
  const [found] = await ctx.db.select({ id: company.id }).from(company).limit(1);
  return found !== undefined;
}

/**
 * Registers a company and invites its first admin by email, in one
 * transaction. Staff see the real invitation status. The transaction first
 * checks the actor's `company:create` again as it is by then
 * (`assertStillManages`), so staff demoted, removed or deactivated while the
 * request was under way can't register a company and invite its Admin.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:create`.
 * @param input - Form input.
 * @param input.name - Company name.
 * @param input.slug - URL name; must be unique.
 * @param input.adminEmail - Email address of the company's first admin.
 * @param input.locale - The language of their invitation, one Adiutor offers; by default
 *   Adiutor's default language, else English (US). An Admin who has an account with a saved language gets that instead.
 * @returns The new company's ID and URL name, and the invitation status.
 * @throws {ServiceError} `forbidden` without `company:create` (also when it's gone by the time the
 *   change is made), `rate_limited` when the actor has sent too many invitations
 *   (`RATE_LIMITS.invitesPerUser`), `conflict` when the URL name is taken.
 */
export async function registerCompany(
  ctx: ServiceContext,
  actor: Actor,
  input: { name: string; slug: string; adminEmail: string; locale?: Locale },
): Promise<{ companyId: string; slug: string; inviteStatus: InviteStatus }> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'company:create');
  const name = companyNameSchema.parse(input.name);
  const slug = slugSchema.parse(input.slug);
  const adminEmail = emailSchema.parse(input.adminEmail);
  await assertLanguageOffered(ctx.db, input.locale);
  // Its first Admin gets the company's Admin role, which needs a recent confirmation.
  assertConfirmedForGrant(actor, { target: { type: 'company' }, role: COMPANY_ADMIN_ROLE });
  // The first Admin's invitation is an email sent to someone else, like any invitation.
  await assertInviteSenderLimit(ctx, actor.id);

  try {
    const { created, invitation } = await ctx.db.transaction(async (tx) => {
      // The rights the actor was loaded with may be gone by now: only their row as locked counts.
      await assertStillManages(tx, actor, null, 'company:create');
      const inserted = firstRow(
        await tx.insert(company).values({ name, slug, createdBy: actor.id }).returning(),
        'the new company',
      );
      await recordEvent(
        ctx,
        {
          action: 'company_created',
          actorUserId: actor.id,
          companyId: inserted.id,
          details: { name, slug },
        },
        tx,
      );
      const invited = await createSentInvitation(ctx, tx, actor, {
        target: { companyId: inserted.id, name: inserted.name },
        email: adminEmail,
        role: COMPANY_ADMIN_ROLE,
        locale: input.locale,
      });
      return { created: inserted, invitation: invited };
    });
    // Rendered only now, once the transaction has committed and released its locks.
    await ctx.sendEmail(await invitation.renderEmail(await loadEmailBrand(ctx.db)));
    return {
      companyId: created.id,
      slug: created.slug,
      inviteStatus: visibleStatus(actor, invitation.status),
    };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw slugTakenError();
    }
    throw error;
  }
}

/**
 * Changes a company's name, its URL name or both; what isn't given stays as
 * it is by then, not as the sender last saw it. A new URL name changes the
 * company's address (`/companies/<URL name>`; its ID keeps working).
 *
 * The change and its audit event are one transaction, which first locks the
 * company's row (`FOR NO KEY UPDATE`; company rows come first in the lock
 * order, see `docs/security-measures.md`) and reads the name and URL name it
 * replaces from that row. So a rename is never saved without its event, and
 * two renames at the same moment take turns: the second one's event starts
 * from what the first one saved, not from what both read when they began. A
 * URL name that's taken rolls back both.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:update` in the company.
 * @param input - Form input.
 * @param input.companyId - The company.
 * @param input.name - New name, if it changes.
 * @param input.slug - New URL name, if it changes; must be unique.
 * @returns The URL name now, so the page can move to its address.
 * @throws {ServiceError} `conflict` when the URL name is taken, `not_found` when the company is
 *   gone.
 */
export async function updateCompany(
  ctx: ServiceContext,
  actor: Actor,
  input: { companyId: string; name?: string | undefined; slug?: string | undefined },
): Promise<{ slug: string }> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.companyId);
  assertPermission(access.permissions, 'company:update');
  const newName = input.name === undefined ? undefined : companyNameSchema.parse(input.name);
  const newSlug = input.slug === undefined ? undefined : slugSchema.parse(input.slug);
  try {
    // The catch is around the whole transaction: a unique violation ends it.
    return await ctx.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ name: company.name, slug: company.slug })
        .from(company)
        .where(eq(company.id, access.company.id))
        .for('no key update');
      if (!locked) {
        throw notFoundError();
      }
      const name = newName ?? locked.name;
      const slug = newSlug ?? locked.slug;
      await tx.update(company).set({ name, slug }).where(eq(company.id, access.company.id));
      await recordEvent(
        ctx,
        {
          action: 'company_updated',
          actorUserId: actor.id,
          companyId: access.company.id,
          details: { from: { name: locked.name, slug: locked.slug }, to: { name, slug } },
        },
        tx,
      );
      return { slug };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw slugTakenError();
    }
    throw error;
  }
}

/**
 * Deactivates or reactivates a company. While deactivated, its members
 * can't use it; nothing is deleted. Reactivating makes MFA required again
 * for its Admins, so their sessions without it end (`withMfaPromotion`).
 *
 * The transaction first locks the company's row (`FOR NO KEY UPDATE`; company
 * rows come first in the lock order, see `docs/security-measures.md`) and
 * refuses a company that's already in that state (e.g. deactivated by
 * someone else since the page was opened), so the audit log records only
 * real changes and the first deactivation's date stays.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:deactivate` in the company.
 * @param input - Which company and what to do.
 * @param input.companyId - The company.
 * @param input.active - `true` to reactivate, `false` to deactivate.
 * @throws {ServiceError} `conflict` when the company is already deactivated, or already active,
 *   or is to be deleted (`errors.deletion.cancelFirst`); `not_found` when it's gone or being
 *   deleted.
 */
export async function setCompanyActive(
  ctx: ServiceContext,
  actor: Actor,
  input: { companyId: string; active: boolean },
): Promise<void> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.companyId);
  assertPermission(access.permissions, 'company:deactivate');
  await ctx.db.transaction(async (tx) => {
    const [locked] = await tx
      .select({
        deactivatedAt: company.deactivatedAt,
        deletionStartedAt: company.deletionStartedAt,
      })
      .from(company)
      .where(eq(company.id, access.company.id))
      .for('no key update');
    if (!locked) {
      throw notFoundError();
    }
    if ((locked.deactivatedAt === null) === input.active) {
      throw new ServiceError(
        'conflict',
        input.active ? 'errors.companies.alreadyActive' : 'errors.companies.alreadyDeactivated',
      );
    }
    // A company that's to be deleted stays deactivated until the deletion is cancelled
    // (decision 0104); one whose deletion has started is gone already.
    if (locked.deletionStartedAt !== null) {
      throw notFoundError();
    }
    if (input.active && (await hasPlannedDeletion(tx, access.company.id))) {
      throw new ServiceError('conflict', 'errors.deletion.cancelFirst');
    }
    const admins = await tx
      .select({ userId: membership.userId })
      .from(membership)
      .where(
        and(eq(membership.companyId, access.company.id), eq(membership.role, COMPANY_ADMIN_ROLE)),
      );
    await withMfaPromotion(
      ctx,
      tx,
      admins.map((admin) => admin.userId),
      async () => {
        await tx
          .update(company)
          .set({ deactivatedAt: input.active ? null : sql`now()` })
          .where(eq(company.id, access.company.id));
        // SLA times stand still while the company is deactivated (decision 0061); its open
        // requests follow.
        await queueDeadlineSweep(tx, { companyId: access.company.id, slaId: null });
        if (input.active) {
          await tx
            .update(companyInactivePeriod)
            .set({ endedAt: sql`now()` })
            .where(
              and(
                eq(companyInactivePeriod.companyId, access.company.id),
                isNull(companyInactivePeriod.endedAt),
              ),
            );
        } else {
          await tx
            .insert(companyInactivePeriod)
            .values({ companyId: access.company.id, startedAt: sql`now()` });
          // Its people no longer read its projects: off their tasks, unless in them another way.
          await tidyTaskPeople(tx, { companyId: access.company.id });
        }
        await recordEvent(
          ctx,
          {
            action: input.active ? 'company_reactivated' : 'company_deactivated',
            actorUserId: actor.id,
            companyId: access.company.id,
            details: { name: access.company.name },
          },
          tx,
        );
      },
      { companyId: access.company.id },
    );
  });
}
