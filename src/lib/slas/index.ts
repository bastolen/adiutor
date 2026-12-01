/**
 * @file SLAs: the response and resolution times the staff promise companies,
 * per request type (decision 0061). This is the module's public API: the
 * ways times are counted, their limits, the business hours and the clock
 * times and calendar days they're written with. The code lives in the files
 * next to it, and nothing outside this folder imports them directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it.
 */
export {
  type DeadlineFilter,
  DEADLINE_FILTERS,
  DEADLINE_KINDS,
  type DeadlineFacts,
  type DeadlineLabel,
  deadlineLabels,
  type DeadlineKind,
  type DeadlineState,
  DEADLINE_STATES,
  deadlineStatus,
  type DeadlineStatus,
  type DeadlineTarget,
  DUE_SOON_SHARE,
  isDeadlineFilter,
  isDeadlineKind,
  PAUSING_STATUSES,
  pausedStretches,
  workOutDeadline,
  type WorkedOutDeadline,
} from './deadlines';
export {
  type BusinessHours,
  businessHoursProblem,
  type BusinessHoursProblem,
  clockTime,
  DEFAULT_BUSINESS_HOURS,
  hoursAndMinutes,
  isCalendarDay,
  isSlaCounting,
  isWeekday,
  MINUTES_PER_DAY,
  minutesOfClockTime,
  SLA_COUNTINGS,
  SLA_MAX_HOURS,
  SLA_MAX_MINUTES,
  SLA_MIN_MINUTES,
  type SlaCounting,
  type Weekday,
  WEEKDAYS,
} from './values';
export {
  afterCounted,
  countedBetween,
  countedStretches,
  localDate,
  momentOf,
  type Stretch,
  type WorkCalendar,
} from './work-calendar';
export {
  isReportMonth,
  isReportOutcome,
  metShare,
  outcomeParts,
  REPORT_MONTHS,
  REPORT_OUTCOMES,
  type ReportOutcome,
  reportOutcome,
  type ReportResult,
} from './report';
