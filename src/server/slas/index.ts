/**
 * @file SLAs: the response and resolution times the staff promise companies,
 * per request type (decision 0061). This is the module's public API; the
 * files next to it are its internals: who may manage them (`access.ts`),
 * the SLAs themselves with their times (`manage.ts`), a company's SLA
 * (`company-sla.ts`), and the business hours and closed days they're
 * counted with (`calendar.ts`).
 */
export {
  addClosedDay,
  type BusinessHoursInput,
  type BusinessHoursView,
  type ClosedDayView,
  getBusinessHours,
  listClosedDays,
  loadWorkCalendar,
  removeClosedDay,
  setBusinessHours,
} from './calendar';
export {
  type CompanySlaName,
  companySlas,
  type CompanySlaView,
  getCompanySla,
  setCompanySla,
  showsCompanySla,
} from './company-sla';
export {
  addSla,
  archiveSla,
  listSlas,
  restoreSla,
  type SlaInput,
  type SlaTarget,
  type SlaTimesInput,
  type SlaView,
  slasInUse,
  updateSla,
} from './manage';
export {
  getSlaReport,
  outcomeCondition,
  type ReportCount,
  type ReportRow,
  reportTimeZone,
  type SlaReport,
} from './report';
