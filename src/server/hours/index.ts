/**
 * @file Logged time and prepaid hours (decisions 0066 and 0068). This is the
 * module's public API; the files next to it are its internals: its settings
 * (`settings.ts`), a company's bundles of prepaid hours (`bundles.ts`) and
 * what the staff read of them (`company-hours.ts`). Logging time on a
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
  type CompanyHoursView,
  type CompanyTimeRow,
  getCompanyHours,
  listCompanyTime,
  readCompanyBalance,
  showsCompanyHours,
} from './company-hours';
export {
  assertHoursOn,
  getHoursSettings,
  type HoursSettings,
  type HoursSettingsInput,
  readHoursSettings,
  setHoursSettings,
} from './settings';
