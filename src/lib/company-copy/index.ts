/**
 * @file What the pages and the server share about the copies of a company's
 * data (decision 0102): the states a copy goes through and how long and how
 * often one is made. Free of zod and server code.
 */

/** Whether a copy is being made, ready to download, or failed. */
export const COMPANY_COPY_STATES = ['making', 'ready', 'failed'] as const;

/** A copy's state. */
export type CompanyCopyState = (typeof COMPANY_COPY_STATES)[number];

/**
 * Whose copy it is (decision 0103): the company's, read as an Admin of that
 * company, or the staff's, read as a staff Admin and only for staff Admins.
 */
export const COMPANY_COPY_KINDS = ['company', 'staff'] as const;

/** A copy's kind. */
export type CompanyCopyKind = (typeof COMPANY_COPY_KINDS)[number];

/** What a copy collects, one after the other. */
export const COMPANY_COPY_STAGES = ['requests', 'projects', 'people', 'hours', 'about'] as const;

/** What a copy's next step collects. */
export type CompanyCopyStage = (typeof COMPANY_COPY_STAGES)[number];

/** How many days a copy can be downloaded, from when it's ready. */
export const COMPANY_COPY_DAYS = 7;

/** How many copies of each kind of one company can be made in 24 hours. */
export const COMPANY_COPIES_PER_DAY = 3;

/** After how many hours a copy that still isn't ready counts as failed. */
export const COMPANY_COPY_STUCK_HOURS = 24;

/**
 * The address a part of a copy is downloaded from.
 *
 * @param company - The company's ID or URL name.
 * @param copyId - The copy.
 * @param part - The part, from 1.
 * @returns The path.
 */
export function companyCopyPath(company: string, copyId: string, part: number): string {
  return `/companies/${encodeURIComponent(company)}/data/${copyId}/${part}`;
}
