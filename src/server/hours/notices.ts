/**
 * @file The emails about a company's reserved hours (decision 0071): the
 * `reserved-hours` job's check of every company with a bundle, and what an
 * email reads when it's sent.
 *
 * The check compares each company with what it saw last time
 * (`company_hours`): a fall to low or used up is news only when more
 * counted time was logged since (`levelNews`); a bundle that isn't told of
 * yet was added; one that ends within 30 days with hours left is about to
 * expire, once per last day. It notes what it saw and what it told of in
 * the company's transaction, and queues one `hours-notice` job per person
 * and piece of news there, so nothing is told twice and nothing is lost.
 * The first time it sees a company it tells nothing of its balance. While
 * logging time is off it does nothing at all; while an email is switched
 * off, or the company is deactivated, it notes all the same and tells
 * nobody, so turning it on again never sends old news. Nothing here imports
 * the requests.
 */
import { and, asc, eq, exists, isNotNull, isNull, or, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { company, companyHours, hoursBundle, hoursBundleVersion } from '@/db/schema';
import {
  expiresSoon,
  hoursBalance,
  type HoursNoticeKind,
  type HoursSeen,
  hoursLevel,
  levelNews,
} from '@/lib/hours';

import type { ServiceContext } from '../context';
import { type HoursNoticePayload, hoursNoticeJob, queueJobs } from '../queue';
import { readToday, readUsage } from './company-hours';
import { hoursNoticeRecipients, stillToTell } from './notice-recipients';
import { type HoursSettings, readHoursSettings } from './settings';

/** How many companies one run looks at, at most: those looked at longest ago first. */
const MAX_COMPANIES = 500;

/** One piece of news about a company's reserved hours. */
interface HoursNews {
  /** What it tells of. */
  kind: HoursNoticeKind;
  /** The bundle it's about, or `null` for news about the balance. */
  bundleId: string | null;
}

/**
 * Who added a bundle, who isn't told that it was added.
 *
 * @param tx - The check's transaction.
 * @param bundleId - The bundle.
 * @returns Their user ID, or `null` when their account is gone.
 */
async function bundleAdder(tx: DatabaseTransaction, bundleId: string): Promise<string | null> {
  const [added] = await tx
    .select({ userId: hoursBundleVersion.userId })
    .from(hoursBundleVersion)
    .where(and(eq(hoursBundleVersion.bundleId, bundleId), eq(hoursBundleVersion.version, 1)));
  return added?.userId ?? null;
}

/**
 * Checks one company in a transaction of its own, holding a lock of the
 * company's check: works its balance out, decides the news, notes what it
 * saw and told of, and queues the emails.
 *
 * @param ctx - Service context.
 * @param companyId - The company.
 * @param settings - The settings of logged time.
 * @param today - Today in Adiutor's default time zone.
 * @returns How many emails it queued.
 */
async function checkCompany(
  ctx: ServiceContext,
  companyId: string,
  settings: HoursSettings,
  today: string,
): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    // One check of a company at a time, also before its row of what was seen exists (a row lock
    // would lock nothing then, and two first looks would both tell of its bundles).
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`company-hours:${companyId}`}, 0))`,
    );
    const [found] = await tx
      .select({ deactivatedAt: company.deactivatedAt })
      .from(company)
      .where(eq(company.id, companyId));
    if (!found) {
      return 0;
    }
    const [before] = await tx
      .select({ level: companyHours.level, countedMinutes: companyHours.countedMinutes })
      .from(companyHours)
      .where(eq(companyHours.companyId, companyId));
    const bundles = await tx
      .select({
        id: hoursBundle.id,
        minutes: hoursBundle.minutes,
        startsOn: hoursBundle.startsOn,
        endsOn: hoursBundle.endsOn,
        addedToldAt: hoursBundle.addedToldAt,
        expiryToldFor: hoursBundle.expiryToldFor,
      })
      .from(hoursBundle)
      .where(and(eq(hoursBundle.companyId, companyId), isNull(hoursBundle.removedAt)));
    if (bundles.length === 0) {
      // Without a bundle there's nothing to tell; a bundle added later starts afresh.
      await tx.delete(companyHours).where(eq(companyHours.companyId, companyId));
      return 0;
    }

    const usage = await readUsage(tx, companyId);
    const balance = hoursBalance(bundles, usage, today);
    const now: HoursSeen = {
      level: hoursLevel(balance, settings.lowMinutes),
      countedMinutes: usage.reduce((sum, day) => sum + day.minutes, 0),
    };
    const news: HoursNews[] = [];
    const fall = levelNews(before ?? null, now);
    if (fall !== null) {
      news.push({ kind: fall, bundleId: null });
    }
    const left = new Map(balance.bundles.map((use) => [use.id, use.left]));
    for (const bundle of bundles) {
      const soon = expiresSoon(bundle.endsOn, today);
      if (bundle.addedToldAt === null) {
        // The email that it was added names its last day, so a near one isn't told of again.
        news.push({ kind: 'added', bundleId: bundle.id });
        // eslint-disable-next-line no-await-in-loop -- A company's bundles, in one transaction.
        await tx
          .update(hoursBundle)
          .set({ addedToldAt: sql`now()`, ...(soon ? { expiryToldFor: bundle.endsOn } : {}) })
          .where(eq(hoursBundle.id, bundle.id));
      } else if (soon && bundle.expiryToldFor !== bundle.endsOn && (left.get(bundle.id) ?? 0) > 0) {
        news.push({ kind: 'expiring', bundleId: bundle.id });
        // eslint-disable-next-line no-await-in-loop -- As above.
        await tx
          .update(hoursBundle)
          .set({ expiryToldFor: bundle.endsOn })
          .where(eq(hoursBundle.id, bundle.id));
      }
    }
    await tx
      .insert(companyHours)
      .values({ companyId, ...now, checkedAt: sql`now()` })
      .onConflictDoUpdate({
        target: companyHours.companyId,
        set: { ...now, checkedAt: sql`now()` },
      });

    if (found.deactivatedAt !== null) {
      return 0;
    }
    const payloads: HoursNoticePayload[] = [];
    for (const item of news.filter(({ kind }) => settings.emails[kind])) {
      const except =
        item.kind === 'added' && item.bundleId !== null
          ? // eslint-disable-next-line no-await-in-loop -- As above.
            await bundleAdder(tx, item.bundleId)
          : null;
      // eslint-disable-next-line no-await-in-loop -- As above.
      const recipients = await hoursNoticeRecipients(tx, companyId, except);
      payloads.push(
        ...recipients.map((recipient) => ({
          ...recipient,
          companyId,
          kind: item.kind,
          bundleId: item.bundleId,
        })),
      );
    }
    if (payloads.length > 0) {
      await queueJobs(tx, hoursNoticeJob, payloads);
    }
    return payloads.length;
  });
}

/**
 * Checks the reserved hours of every company that has a bundle, or had one
 * when it was last checked, a company at a time and those looked at longest
 * ago first, until the run's deadline. Does nothing while logging time is
 * off. Safe to run again: each company is checked under its lock, and news
 * once noted is never told again.
 *
 * @param ctx - Service context.
 * @param stopAt - When to stop starting new work.
 * @returns How many companies it checked and how many emails it queued.
 */
export async function checkHoursNotices(
  ctx: ServiceContext,
  stopAt: Date,
): Promise<{ companies: number; notices: number }> {
  const settings = await readHoursSettings(ctx.db);
  if (!settings.enabled) {
    return { companies: 0, notices: 0 };
  }
  const today = await readToday(ctx.db);
  const rows = await ctx.db
    .select({ id: company.id })
    .from(company)
    .leftJoin(companyHours, eq(companyHours.companyId, company.id))
    .where(
      or(
        isNotNull(companyHours.id),
        exists(
          ctx.db
            .select({ id: hoursBundle.id })
            .from(hoursBundle)
            .where(and(eq(hoursBundle.companyId, company.id), isNull(hoursBundle.removedAt))),
        ),
      ),
    )
    .orderBy(sql`${companyHours.checkedAt} asc nulls first`, asc(company.id))
    .limit(MAX_COMPANIES);
  let companies = 0;
  let notices = 0;
  for (const { id } of rows) {
    if (Date.now() >= stopAt.getTime()) {
      break;
    }
    // eslint-disable-next-line no-await-in-loop -- One company at a time, each in its own transaction.
    notices += await checkCompany(ctx, id, settings, today);
    companies += 1;
  }
  return { companies, notices };
}

/** A bundle as an email about it shows it. */
export interface NoticeBundle {
  /** The hours reserved, in minutes. */
  minutes: number;
  /** Its first day, `YYYY-MM-DD`. */
  startsOn: string;
  /** Its last day, `YYYY-MM-DD`, or `null`. */
  endsOn: string | null;
  /** Its reference, such as a project code, or `null`. */
  reference: string | null;
  /** The minutes left of it today. */
  left: number;
}

/** What an email about a company's reserved hours shows, read when it's sent. */
export interface HoursNoticeToSend {
  /** The recipient's address. */
  email: string;
  /** The recipient's saved language, if any (`recipientLocale` decides). */
  locale: string | null;
  /** The company's name. */
  company: string;
  /** The company's URL name, for the link to its Hours tab. */
  slug: string;
  /** The minutes it has left today, below zero when over; `null` before a bundle has started. */
  left: number | null;
  /** What reserved hours are low below, in minutes. */
  lowMinutes: number;
  /** The bundle, for news about one; `null` otherwise. */
  bundle: NoticeBundle | null;
}

/**
 * Reads what an email about a company's reserved hours shows, as things are
 * when it's sent, or `null` when it's no longer to be sent: logging time or
 * that email is off, the company is gone or deactivated, the recipient is no
 * longer one to tell, the bundle was removed, the balance no longer stands
 * as the news says (hours were added meanwhile), or a bundle about to expire
 * has a new last day or nothing left.
 *
 * @param ctx - Service context.
 * @param payload - The queued job's payload.
 * @returns What to show, or `null` to skip the email.
 */
export async function readHoursNotice(
  ctx: ServiceContext,
  payload: HoursNoticePayload,
): Promise<HoursNoticeToSend | null> {
  const settings = await readHoursSettings(ctx.db);
  if (!settings.enabled || !settings.emails[payload.kind]) {
    return null;
  }
  const [found] = await ctx.db
    .select({ name: company.name, slug: company.slug, deactivatedAt: company.deactivatedAt })
    .from(company)
    .where(eq(company.id, payload.companyId));
  if (!found || found.deactivatedAt !== null) {
    return null;
  }
  const recipient = await stillToTell(ctx.db, payload, payload.companyId);
  if (!recipient) {
    return null;
  }
  const bundles = await ctx.db
    .select({
      id: hoursBundle.id,
      minutes: hoursBundle.minutes,
      startsOn: hoursBundle.startsOn,
      endsOn: hoursBundle.endsOn,
      reference: hoursBundle.reference,
      expiryToldFor: hoursBundle.expiryToldFor,
    })
    .from(hoursBundle)
    .where(and(eq(hoursBundle.companyId, payload.companyId), isNull(hoursBundle.removedAt)));
  const [usage, today] = await Promise.all([
    readUsage(ctx.db, payload.companyId),
    readToday(ctx.db),
  ]);
  const balance = hoursBalance(bundles, usage, today);
  const level = hoursLevel(balance, settings.lowMinutes);
  const shown = {
    email: recipient.email,
    locale: recipient.locale,
    company: found.name,
    slug: found.slug,
    left: balance.started ? balance.left : null,
    lowMinutes: settings.lowMinutes,
  };
  if (payload.kind === 'low' || payload.kind === 'usedUp') {
    return level === payload.kind ? { ...shown, bundle: null } : null;
  }
  const bundle = bundles.find(({ id }) => id === payload.bundleId);
  if (!bundle) {
    return null;
  }
  const bundleLeft = balance.bundles.find(({ id }) => id === bundle.id)?.left ?? 0;
  if (
    payload.kind === 'expiring' &&
    (bundle.expiryToldFor !== bundle.endsOn ||
      !expiresSoon(bundle.endsOn, today) ||
      bundleLeft <= 0)
  ) {
    return null;
  }
  return {
    ...shown,
    bundle: {
      minutes: bundle.minutes,
      startsOn: bundle.startsOn,
      endsOn: bundle.endsOn,
      reference: bundle.reference,
      left: bundleLeft,
    },
  };
}
