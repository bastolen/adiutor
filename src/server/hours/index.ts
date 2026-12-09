/**
 * @file Logged time and prepaid hours (decision 0066). This is the module's
 * public API; the files next to it are its internals: its settings
 * (`settings.ts`). It never imports the requests.
 */
export {
  assertHoursOn,
  getHoursSettings,
  type HoursSettings,
  type HoursSettingsInput,
  readHoursSettings,
  setHoursSettings,
} from './settings';
