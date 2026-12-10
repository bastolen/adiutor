/**
 * @file The status changes the Requests report counts, as conditions on
 * `request_entry`: a request solved or cancelled while it was still being
 * worked on, and one reopened. The counts (`requests.ts`) and the solution
 * time (`times.ts`) read the same change, so a request solved in a month is
 * the one whose solution time counts in it.
 */
import { and, eq, inArray, type SQL } from 'drizzle-orm';

import { requestEntry } from '@/db/schema';
import { defined } from '@/lib/defined';
import { ACTIVE_REQUEST_STATUSES, CLOSED_REQUEST_STATUSES } from '@/lib/requests';

/** The kinds of status change the report counts. */
export type RequestChange = 'solved' | 'cancelled' | 'reopened';

/**
 * The status changes that close a request, reopen one, or do either, as a
 * condition on `request_entry`. A change between Done and Cancelled leaves a
 * request closed, so it's none of them.
 */
export const CHANGES: Readonly<Record<RequestChange, SQL>> = Object.freeze({
  /** From a status that's worked on to Done. */
  solved: defined(
    and(
      eq(requestEntry.kind, 'status'),
      inArray(requestEntry.fromValue, ACTIVE_REQUEST_STATUSES),
      eq(requestEntry.toValue, 'done'),
    ),
    'the condition of a solved request',
  ),
  /** From a status that's worked on to Cancelled. */
  cancelled: defined(
    and(
      eq(requestEntry.kind, 'status'),
      inArray(requestEntry.fromValue, ACTIVE_REQUEST_STATUSES),
      eq(requestEntry.toValue, 'cancelled'),
    ),
    'the condition of a cancelled request',
  ),
  /** From Done or Cancelled back to a status that's worked on. */
  reopened: defined(
    and(
      eq(requestEntry.kind, 'status'),
      inArray(requestEntry.fromValue, CLOSED_REQUEST_STATUSES),
      inArray(requestEntry.toValue, ACTIVE_REQUEST_STATUSES),
    ),
    'the condition of a reopened request',
  ),
});
