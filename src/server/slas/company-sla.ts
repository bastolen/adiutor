/**
 * @file A company's SLA (decision 0061): what its SLA tab shows to everyone
 * who reads the company's requests (the SLA's name, its times per request
 * type, the business hours and the closed days to come), giving the company
 * an SLA, or none, which the staff who edit companies may, and the SLAs the
 * staff's companies table shows (`companySlas`).
 */
import { asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import { company, companySla, sla, slaClosedDay, slaTarget } from '@/db/schema';
import { todayIn } from '@/lib/calendar';
import type { BusinessHours } from '@/lib/slas';

import {
  assertNotSignedInAs,
  assertPermission,
  type CompanyAccess,
  getCompanyAccess,
  getGlobalPermissions,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, parseId, ServiceError } from '../errors';
import { queueDeadlineSweep } from '../queue';
import { readSettings } from '../settings';
import { type SlaTarget, slasInUse } from './manage';

/** How many closed days to come the SLA tab lists. */
const UPCOMING_CLOSED_DAYS = 10;

/** A company's SLA as its tab shows it. */
export interface CompanySlaView {
  /**
   * The SLA, or `null` while the company has none (only the staff see the tab then). Whether
   * it's archived is told to the staff only.
   */
  sla: { id: string; name: string; archived: boolean; targets: SlaTarget[] } | null;
  /** The business hours and working days the SLA's times are counted with. */
  businessHours: BusinessHours;
  /** The default time zone, which they follow. */
  timeZone: string;
  /** The closed days from today on, the soonest first, at most ten. */
  closedDays: { day: string; name: string }[];
  /**
   * The SLAs the company can be given, by name (those that aren't archived, and its own even
   * if it is), for whoever may change it (`company:update`); `null` for everyone else, who
   * never learns the names of other SLAs.
   */
  choices: { id: string; name: string }[] | null;
}

/**
 * The SLA a company has, if any.
 *
 * @param ctx - Service context.
 * @param companyId - The company's ID.
 * @returns The SLA's ID, name and whether it's archived, or `undefined`.
 */
async function slaOfCompany(ctx: ServiceContext, companyId: string) {
  const [row] = await ctx.db
    .select({ id: sla.id, name: sla.name, archivedAt: sla.archivedAt })
    .from(companySla)
    .innerJoin(sla, eq(sla.id, companySla.slaId))
    .where(eq(companySla.companyId, companyId));
  return row;
}

/** A company's SLA as the staff's companies table shows it. */
export interface CompanySlaName {
  /** The SLA's name. */
  name: string;
  /** Whether the SLA is archived, so the company should get another. */
  archived: boolean;
}

/**
 * The SLAs of the given companies, for the staff's companies table: the staff
 * who see every company (global `company:view`) read them, as they read each
 * company's SLA tab. A company without an SLA isn't in the map.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs global `company:view`.
 * @param companyIds - The companies on the table's page.
 * @returns Each company's SLA, by the company's ID.
 * @throws {ServiceError} `forbidden` without global `company:view`.
 */
export async function companySlas(
  ctx: ServiceContext,
  actor: Actor,
  companyIds: readonly string[],
): Promise<Map<string, CompanySlaName>> {
  assertPermission(getGlobalPermissions(actor), 'company:view');
  if (companyIds.length === 0) {
    return new Map();
  }
  const rows = await ctx.db
    .select({ companyId: companySla.companyId, name: sla.name, archivedAt: sla.archivedAt })
    .from(companySla)
    .innerJoin(sla, eq(sla.id, companySla.slaId))
    .where(inArray(companySla.companyId, [...companyIds]));
  return new Map(
    rows.map((row) => [row.companyId, { name: row.name, archived: row.archivedAt !== null }]),
  );
}

/**
 * Whether a reader gets the company's SLA tab: the staff (every staff role
 * reads what only the staff see) once Adiutor has any SLA (`slasInUse`), so
 * they can give it one; the company's people once it has an SLA.
 *
 * @param ctx - Service context.
 * @param access - The reader's access to the company.
 * @returns Whether the tab is shown.
 */
export async function showsCompanySla(
  ctx: ServiceContext,
  access: CompanyAccess,
): Promise<boolean> {
  if (!access.permissions.has('requests:view')) {
    return false;
  }
  if (access.permissions.has('requests:view-internal')) {
    return slasInUse(ctx.db);
  }
  return (await ctx.db.$count(companySla, eq(companySla.companyId, access.company.id))) > 0;
}

/**
 * Loads what a company's SLA tab shows.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:view` in the company.
 * @param ref - The company.
 * @param ref.company - Its ID or URL name.
 * @returns The company's SLA, the calendar it's counted with, and the choices for those who may
 *   change it.
 * @throws {ServiceError} `not_found` when the reader may not see the company, or the company has no
 *   SLA and the reader is someone at the company or Adiutor has no SLA at all; `forbidden` without
 *   `requests:view`.
 */
export async function getCompanySla(
  ctx: ServiceContext,
  actor: Actor,
  ref: { company: string },
): Promise<CompanySlaView> {
  const access = await getCompanyAccess(ctx.db, actor, ref.company);
  assertPermission(access.permissions, 'requests:view');
  const current = await slaOfCompany(ctx, access.company.id);
  // Without an SLA of its own, the tab is the staff's, and theirs only once Adiutor has any SLA.
  if (
    !current &&
    (!access.permissions.has('requests:view-internal') || !(await slasInUse(ctx.db)))
  ) {
    throw notFoundError();
  }
  const settings = await readSettings(ctx.db, ['slas.business_hours', 'staff.default_time_zone']);
  const timeZone = settings['staff.default_time_zone'];
  const mayChoose = access.permissions.has('company:update');
  const [targets, closedDays, choices] = await Promise.all([
    current
      ? ctx.db
          .select({
            type: slaTarget.requestTypeKey,
            counting: slaTarget.counting,
            responseMinutes: slaTarget.responseMinutes,
            resolutionMinutes: slaTarget.resolutionMinutes,
          })
          .from(slaTarget)
          .where(eq(slaTarget.slaId, current.id))
      : [],
    ctx.db
      .select({ day: slaClosedDay.day, name: slaClosedDay.name })
      .from(slaClosedDay)
      .where(gte(slaClosedDay.day, todayIn(timeZone)))
      .orderBy(asc(slaClosedDay.day))
      .limit(UPCOMING_CLOSED_DAYS),
    mayChoose
      ? ctx.db
          .select({ id: sla.id, name: sla.name })
          .from(sla)
          .where(
            current ? or(isNull(sla.archivedAt), eq(sla.id, current.id)) : isNull(sla.archivedAt),
          )
          .orderBy(asc(sql`lower(${sla.name})`), asc(sla.id))
      : null,
  ]);
  return {
    sla: current
      ? {
          id: current.id,
          name: current.name,
          // Whether it's archived is the staff's business, like the names of other SLAs.
          archived: access.permissions.has('requests:view-internal') && current.archivedAt !== null,
          targets,
        }
      : null,
    businessHours: settings['slas.business_hours'],
    timeZone,
    closedDays,
    choices,
  };
}

/**
 * Gives a company an SLA, another one, or none. An archived SLA can't be
 * given, but a company that has one keeps it until it's given another.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:update` in the company.
 * @param input - The company and the SLA.
 * @param input.company - The company's ID or URL name.
 * @param input.sla - The SLA's ID, or an empty string for none.
 * @returns Whether it changed, and the SLA's name now (`null` for none), for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` (the company or the SLA), `invalid`
 *   for an archived SLA the company doesn't have (`errors.slas.archivedChoice`).
 */
export async function setCompanySla(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string; sla: string },
): Promise<{ changed: boolean; name: string | null }> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, 'company:update');
  // In small letters, as the database gives IDs, so the same SLA in capitals is no change.
  const wanted = input.sla === '' ? null : parseId(input.sla).toLowerCase();
  const companyId = access.company.id;
  return ctx.db.transaction(async (tx) => {
    // The company's own row first, then the SLA's (see "Lock order").
    await tx
      .select({ id: company.id })
      .from(company)
      .where(eq(company.id, companyId))
      .for('no key update');
    const [current] = await tx
      .select({ slaId: companySla.slaId, name: sla.name })
      .from(companySla)
      .innerJoin(sla, eq(sla.id, companySla.slaId))
      .where(eq(companySla.companyId, companyId));
    if ((current?.slaId ?? null) === wanted) {
      return { changed: false, name: current?.name ?? null };
    }
    let chosen: { id: string; name: string } | null = null;
    if (wanted) {
      const [found] = await tx
        .select({ id: sla.id, name: sla.name, archivedAt: sla.archivedAt })
        .from(sla)
        .where(eq(sla.id, wanted))
        .for('share');
      if (!found) {
        throw notFoundError();
      }
      if (found.archivedAt !== null) {
        throw new ServiceError('invalid', 'errors.slas.archivedChoice');
      }
      chosen = { id: found.id, name: found.name };
      await tx
        .insert(companySla)
        .values({ companyId, slaId: found.id })
        .onConflictDoUpdate({
          target: companySla.companyId,
          set: { slaId: found.id, createdAt: sql`now()` },
        });
    } else {
      await tx.delete(companySla).where(eq(companySla.companyId, companyId));
    }
    // Its open requests follow the change.
    await queueDeadlineSweep(tx, { companyId, slaId: null });
    await recordEvent(
      ctx,
      {
        action: 'company_sla_changed',
        actorUserId: actor.id,
        companyId,
        details: {
          from: current ? { sla: current.slaId, name: current.name } : null,
          to: chosen ? { sla: chosen.id, name: chosen.name } : null,
        },
      },
      tx,
    );
    return { changed: true, name: chosen?.name ?? null };
  });
}
