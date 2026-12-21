/**
 * @file Logged time and reserved hours (decisions 0066, 0068 and 0069). This
 * is the module's public API; the files next to it are its internals: its
 * settings (`settings.ts`), a company's bundles of reserved hours
 * (`bundles.ts`), what the staff and the company's Admins read of them,
 * per month too (`company-hours.ts`), which time a company's people see
 * (`company-time.ts`), the hours report on Reports (`report.ts`) with
 * its CSV files (`export.ts`), and the emails about reserved hours
 * (`notices.ts`, with who gets them in `notice-recipients.ts`). Logging time on a
 * request is request work, so it lives with the requests
 * (`src/server/requests/time.ts`), which import this module; this module
 * never imports the requests.
 */
export {
  addBundle,
  type BundleInput,
  type BundleValues,
  changeBundle,
  type ChangeBundleInput,
  removeBundle,
  type RemoveBundleInput,
} from './bundles';
export {
  type BundleVersionView,
  type BundleView,
  type CompanyBalanceView,
  type CompanyHoursMonth,
  type CompanyHoursView,
  type CompanyTimeRow,
  getCompanyHours,
  listCompanyTime,
  readCompanyBalance,
  showsCompanyHours,
} from './company-hours';
export { seenByCompany } from './company-time';
export { type BundleExportRow, exportBundles, exportTime, type TimeExportRow } from './export';
export { keepsReservedHours, readsCompanyHours } from './notice-recipients';
export {
  checkHoursNotices,
  type HoursNoticeToSend,
  type NoticeBundle,
  readHoursNotice,
} from './notices';
export {
  getHoursReport,
  hasHoursToReport,
  type HoursBalanceRow,
  type HoursReport,
  type HoursRow,
  type ReportCompany,
  showsHoursReport,
} from './report';
export {
  assertHoursOn,
  getHoursSettings,
  type HoursSettings,
  type HoursSettingsInput,
  readHoursSettings,
  setHoursSettings,
} from './settings';
