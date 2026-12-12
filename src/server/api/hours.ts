/**
 * @file What the API reads of companies, of the time logged on a request and
 * of a company's reserved hours (decision 0081), each through the services
 * their pages use: the staff's details reach only the staff, a company sees
 * the time it sees on its pages (`seenByCompany`, decision 0069), and
 * nothing about time while logging time is turned off.
 */
import { asc, inArray } from 'drizzle-orm';
import type { z } from 'zod';

import { company } from '@/db/schema';

import { getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { getCompanyHours } from '../hours';
import { listCompanies } from '../people/companies';
import { getRequest } from '../requests';
import { personOf } from './present';
import { pageAsked, pageLinks, requestRefOf } from './requests';
import type { companyHoursSchema, companyListSchema, requestTimeSchema } from './schemas';

/**
 * Adiutor's address, without a trailing slash, for the links of a page.
 *
 * @param ctx - Service context.
 * @returns The address.
 */
function baseUrlOf(ctx: ServiceContext): string {
  return ctx.baseUrl.replace(/\/$/, '');
}

/**
 * Lists the companies: every company for the staff who may see them (with
 * `search` and paging), and otherwise the companies the caller belongs to.
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param url - The call's address, with its query.
 * @returns The page.
 */
export async function readCompanies(
  ctx: ServiceContext,
  actor: Actor,
  url: URL,
): Promise<z.input<typeof companyListSchema>> {
  const asked = pageAsked(url.searchParams, 25);
  if (getGlobalPermissions(actor).has('company:view')) {
    const listed = await listCompanies(ctx, actor, {
      search: url.searchParams.get('search') ?? undefined,
      page: asked.page,
      size: asked.pageSize,
    });
    return {
      data: listed.items.map((found) => ({
        id: found.id,
        name: found.name,
        slug: found.slug,
        deactivated: found.deactivatedAt !== null,
      })),
      page: listed.page,
      pageSize: listed.size,
      total: listed.total,
      links: pageLinks(
        baseUrlOf(ctx),
        url,
        ['search'],
        { page: listed.page, pageSize: listed.size },
        listed.total,
      ),
    };
  }
  const ids = Object.keys(actor.memberships);
  const rows =
    ids.length === 0
      ? []
      : await ctx.db
          .select({
            id: company.id,
            name: company.name,
            slug: company.slug,
            deactivatedAt: company.deactivatedAt,
          })
          .from(company)
          .where(inArray(company.id, ids))
          .orderBy(asc(company.name), asc(company.id));
  const start = (asked.page - 1) * asked.pageSize;
  return {
    data: rows.slice(start, start + asked.pageSize).map(({ deactivatedAt, ...found }) => ({
      ...found,
      deactivated: deactivatedAt !== null,
    })),
    page: asked.page,
    pageSize: asked.pageSize,
    total: rows.length,
    links: pageLinks(baseUrlOf(ctx), url, [], asked, rows.length),
  };
}

/**
 * Reads the time logged on a request, as its page shows it to the caller:
 * the staff's details for the staff, what the company sees for someone at
 * the company, and nothing while logging time is turned off.
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param ref - The request's number or ID.
 * @param only - One entry's ID, to read that entry alone, however many the request has.
 * @returns The time, or `null` as its schema says.
 * @throws {ServiceError} `not_found` if it doesn't exist or the caller may not read it.
 */
export async function readRequestTime(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  only?: string,
): Promise<z.input<typeof requestTimeSchema>> {
  const { time } = await getRequest(ctx, actor, await requestRefOf(ctx, ref), {
    window: { offset: 0, limit: 0 },
    timeEntry: only,
  });
  if (time === null) {
    return { data: null };
  }
  if (time.audience === 'company') {
    return {
      data: {
        audience: 'company',
        entries: time.entries.map((entry) => ({
          id: entry.id,
          day: entry.day,
          worker: personOf(entry.worker),
          minutes: entry.minutes,
          counts: entry.counts,
          description: entry.description,
        })),
        countedMinutes: time.countedMinutes,
      },
    };
  }
  return {
    data: {
      audience: 'staff',
      entries: time.entries.map((entry) => ({
        id: entry.id,
        day: entry.day,
        worker: personOf(entry.worker),
        minutes: entry.minutes,
        roundedMinutes: entry.roundedMinutes,
        counts: entry.counts,
        shown: entry.shown,
        version: entry.version,
        description: entry.description,
      })),
      countedMinutes: time.countedMinutes,
      totalMinutes: time.totalMinutes,
    },
  };
}

/**
 * Reads a company's reserved hours, as its Hours tab shows them to the
 * caller: the staff always, the company's Admins once it has a bundle, while
 * logging time is turned on.
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param companyRef - The company's ID or URL name.
 * @returns Its reserved hours.
 * @throws {ServiceError} `not_found`, `forbidden`.
 */
export async function readCompanyHours(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string,
): Promise<z.input<typeof companyHoursSchema>> {
  const hours = await getCompanyHours(ctx, actor, { company: companyRef });
  const staff = hours.audience === 'staff';
  return {
    data: {
      audience: hours.audience,
      today: hours.today,
      level: hours.level,
      lowMinutes: hours.lowMinutes,
      balance: {
        started: hours.balance.started,
        leftMinutes: hours.balance.left,
        upcomingMinutes: hours.balance.upcoming,
        usedMinutes: hours.balance.used,
      },
      bundles: hours.bundles.map((bundle) => ({
        id: bundle.id,
        minutes: bundle.minutes,
        startsOn: bundle.startsOn,
        endsOn: bundle.endsOn,
        reference: bundle.reference,
        ...(staff && { note: bundle.note }),
        removed: bundle.removedAt !== null,
        state: bundle.use?.state ?? null,
        usedMinutes: bundle.use?.used ?? null,
        leftMinutes: bundle.use?.left ?? null,
        expiredMinutes: bundle.use?.expired ?? null,
      })),
      months: hours.months.map((month) => ({
        month: month.month,
        reservedMinutes: month.reserved,
        countedMinutes: month.counted,
        notCountedMinutes: month.notCounted,
      })),
    },
  };
}
