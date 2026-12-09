/**
 * @file Logged time and prepaid hours (decision 0066). This is the module's
 * public API; the files next to it are its internals: its settings
 * (`settings.ts`). Logging time on a request is request work, so it lives
 * with the requests (`src/server/requests/time.ts`), which import this
 * module; this module never imports the requests.
 */
export {
  assertHoursOn,
  getHoursSettings,
  type HoursSettings,
  type HoursSettingsInput,
  readHoursSettings,
  setHoursSettings,
} from './settings';
