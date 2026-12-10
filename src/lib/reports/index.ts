/**
 * @file The staff's reports beyond the SLAs and the hours: this is the
 * module's public API. The Requests report's counts (raised, solved,
 * cancelled, reopened and open at a month's end) and how they add up are in
 * `requests.ts`; nothing outside this folder imports it directly. Free of
 * zod and of server code.
 */
export {
  addRequestCounts,
  countsNothing,
  emptyRequestCounts,
  monthTotals,
  openChange,
  periodTotals,
  type RequestCounts,
  type RequestTotals,
} from './requests';
