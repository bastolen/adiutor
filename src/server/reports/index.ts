/**
 * @file The staff's reports beyond the SLAs (`src/server/slas`) and the
 * hours (`src/server/hours`): this is the module's public API. The Requests
 * report on Reports (`requests.ts`) counts the requests raised, solved,
 * cancelled and reopened per month, and how many were open at each month's
 * end, and `showsReports` (`navigation.ts`) says whether someone gets the
 * Reports section of the navigation; nothing outside this folder imports
 * them directly.
 */
export { default as showsReports } from './navigation';
export { getRequestsReport, type RequestsReport, type RequestsReportCompany } from './requests';
export type { LatestRating, RatingTotals, RequestsRatings } from './ratings';
