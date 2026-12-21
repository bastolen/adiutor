/**
 * @file Logged time and reserved hours (decisions 0066, 0068 and 0069). This
 * is the module's public API: how logged time is rounded and how long an
 * entry may be, the limits of a bundle, how a company's balance is worked
 * out, which time a company sees, the months of the hours report, and the
 * emails about reserved hours. The
 * code lives in the files next to it, and nothing outside this folder
 * imports them directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it.
 */
export {
  type BundleState,
  bundleState,
  bundleTakeOrder,
  type BundleTerms,
  type BundleUse,
  type DayUsage,
  type HoursBalance,
  hoursBalance,
  HOURS_LEVELS,
  type HoursLevel,
  hoursLevel,
} from './balance';
export {
  EXPIRY_NOTICE_DAYS,
  expiresSoon,
  HOURS_NOTICE_AUDIENCES,
  HOURS_NOTICE_KINDS,
  HOURS_NOTICES_ON,
  type HoursNoticeAudience,
  type HoursNoticeKind,
  hoursNoticeSwitches,
  type HoursNoticeSwitches,
  type HoursSeen,
  levelNews,
} from './notices';
export { type ReportPeriod, reportMonths, reportPeriod } from './report';
export { type DayEntries, entriesNewlySeen, firstHoursDay } from './seen';
export {
  type BundleChange,
  BUNDLE_CHANGES,
  BUNDLE_LATEST_DAY,
  BUNDLE_MAX_HOURS,
  BUNDLE_MAX_MINUTES,
  BUNDLES_MAX,
  DEFAULT_LOW_MINUTES,
  DEFAULT_TIME_ROUNDING,
  isBundleDay,
  isTimeRounding,
  LOW_MAX_HOURS,
  LOW_MAX_MINUTES,
  roundUpMinutes,
  TIME_EARLIEST_DAY,
  TIME_MAX_HOURS,
  TIME_MAX_MINUTES,
  TIME_ROUNDINGS,
  DELETED_TIME_SOURCES,
  type DeletedTimeSource,
  type TimeRounding,
} from './values';
