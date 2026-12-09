/**
 * @file Logged time and prepaid hours (decision 0066). This is the module's
 * public API: how logged time is rounded and how long an entry may be. The
 * code lives in the files next to it, and nothing outside this folder
 * imports them directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it.
 */
export {
  DEFAULT_TIME_ROUNDING,
  isTimeRounding,
  roundUpMinutes,
  TIME_EARLIEST_DAY,
  TIME_MAX_HOURS,
  TIME_MAX_MINUTES,
  TIME_ROUNDINGS,
  type TimeRounding,
} from './values';
