/**
 * @file Asking for a copy of a company's data, and the list of its copies on
 * the Data tab (decision 0102): the company's copy for its Admins and the
 * staff Admins (`company:copy`), the staff's copy for the staff Admins alone
 * (`company:copy-staff`, decision 0103), never while signed in as someone.
 */
import { and, count, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';

import { companyCopy, user } from '@/db/schema';
import { needsRecentConfirmation } from '@/lib/authz/mfa';
import type { Permission } from '@/lib/authz/permissions';
import {
  COMPANY_COPIES_PER_DAY,
  type CompanyCopyKind,
  type CompanyCopyState,
} from '@/lib/company-copy';
import { visibleName } from '@/lib/display-name';

import {
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
  getCompanyAccess,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { lockCompanyCopies } from '../forget-company-copies';
import { companyCopyJob, queueJob } from '../queue';
import recipientLocale from '../recipient-locale';

/**
 * The permission a kind of copy needs, to make it, see it or download it.
 *
 * @param kind - The kind.
 * @returns `company:copy` for the company's, `company:copy-staff` for the staff's.
 */
export function copyPermission(kind: CompanyCopyKind): Permission {
  return kind === 'staff' ? 'company:copy-staff' : 'company:copy';
}

/** A copy on the Data tab. */
export interface CompanyCopyView {
  /** Its ID, for its address. */
  id: string;
  /** Whose copy it is. */
  kind: CompanyCopyKind;
  /** Whether it's being made, ready, or failed. */
  state: CompanyCopyState;
  /** Who asked for it, by name; `null` when their account has none. */
  askedBy: string | null;
  /** When they asked. */
  createdAt: Date;
  /** Until when it can be downloaded; `null` while it's being made. */
  endsAt: Date | null;
  /** How many requests it holds. */
  requests: number;
  /** How many tasks it holds. */
  tasks: number;
  /** How many parts it comes in. */
  parts: number;
  /** How many bytes it holds, before the ZIP makes them smaller. */
  size: number;
}

/**
 * Lists a company's copies the reader may see, the latest first: the
 * staff's copies only with `company:copy-staff`. There are only ever a few:
 * they're kept for 7 days, and at most 3 of each kind are made in one.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:copy`.
 * @param input - The company.
 * @param input.company - Its ID or URL name.
 * @returns The copies.
 * @throws {ServiceError} `not_found`, `forbidden`.
 */
export async function listCompanyCopies(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string },
): Promise<CompanyCopyView[]> {
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, 'company:copy');
  const kinds: CompanyCopyKind[] = access.permissions.has('company:copy-staff')
    ? ['company', 'staff']
    : ['company'];
  const rows = await ctx.db
    .select({
      id: companyCopy.id,
      kind: companyCopy.kind,
      state: companyCopy.state,
      askedBy: user.name,
      createdAt: companyCopy.createdAt,
      endsAt: companyCopy.endsAt,
      requests: companyCopy.requests,
      tasks: companyCopy.tasks,
      parts: companyCopy.parts,
      size: companyCopy.size,
    })
    .from(companyCopy)
    .leftJoin(user, eq(user.id, companyCopy.requestedBy))
    .where(
      and(
        eq(companyCopy.companyId, access.company.id),
        inArray(companyCopy.kind, kinds),
        // One that's over can't be downloaded any more, also before the daily job deletes it.
        sql`(${companyCopy.endsAt} is null or ${companyCopy.endsAt} > now())`,
      ),
    )
    .orderBy(desc(companyCopy.createdAt), desc(companyCopy.id));
  return rows.map((row) => ({ ...row, askedBy: visibleName(row.askedBy) }));
}

/**
 * Starts a copy of a company's data, also of a deactivated company (for the
 * staff Admins, who still see it). It's made in the background, and whoever
 * asked gets an email when it's ready.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs the kind's permission ({@link copyPermission}), and a
 *   confirmation with their second step from the last 15 minutes.
 * @param input - The company and the kind.
 * @param input.company - Its ID or URL name.
 * @param input.kind - Whose copy: the company's (the default), or the staff's.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found`, `forbidden`,
 *   `confirmation_required`, `conflict` while one of the kind is being made
 *   (`errors.companyCopy.alreadyMaking`), `rate_limited` after `COMPANY_COPIES_PER_DAY` of the
 *   kind in 24 hours (`errors.companyCopy.tooMany`).
 */
export async function startCompanyCopy(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string; kind?: CompanyCopyKind },
): Promise<void> {
  assertNotSignedInAs(actor);
  const { kind = 'company' } = input;
  const permission = copyPermission(kind);
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, permission);
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.companyCopy.confirmationRequired');
  }
  const companyId = access.company.id;
  const [asker] = await ctx.db
    .select({ locale: user.locale })
    .from(user)
    .where(eq(user.id, actor.id));
  const locale = await recipientLocale(ctx, asker?.locale);
  await ctx.db.transaction(async (tx) => {
    await assertStillManages(tx, actor, companyId, permission);
    // Taken by every deletion for good too, so a copy never starts while one is under way.
    await lockCompanyCopies(tx);
    const [making] = await tx
      .select({ id: companyCopy.id })
      .from(companyCopy)
      .where(
        and(
          eq(companyCopy.companyId, companyId),
          eq(companyCopy.kind, kind),
          eq(companyCopy.state, 'making'),
        ),
      );
    if (making) {
      throw new ServiceError('conflict', 'errors.companyCopy.alreadyMaking');
    }
    // The copies there are, not the times someone asked: one that failed, or that a deletion threw
    // away, can be made again at once.
    const [today] = await tx
      .select({ made: count() })
      .from(companyCopy)
      .where(
        and(
          eq(companyCopy.companyId, companyId),
          eq(companyCopy.kind, kind),
          ne(companyCopy.state, 'failed'),
          gt(companyCopy.createdAt, sql`now() - interval '24 hours'`),
        ),
      );
    if ((today?.made ?? 0) >= COMPANY_COPIES_PER_DAY) {
      throw new ServiceError('rate_limited', 'errors.companyCopy.tooMany', {
        maximum: COMPANY_COPIES_PER_DAY,
      });
    }
    const [started] = await tx
      .insert(companyCopy)
      .values({ companyId, kind, requestedBy: actor.id, locale })
      .returning({ id: companyCopy.id });
    if (started) {
      await queueJob(tx, companyCopyJob, { copyId: started.id });
    }
    await recordEvent(
      ctx,
      {
        action: 'company_copy_made',
        actorUserId: actor.id,
        targetUserId: null,
        companyId,
        details: { kind },
      },
      tx,
    );
  });
}
