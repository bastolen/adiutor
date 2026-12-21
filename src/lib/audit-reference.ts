/**
 * @file What an audit event names by its number: the request that was
 * deleted for good, or the request or task whose text lost an earlier
 * version (decision 0099). The audit log and a user's recent activity show
 * it, since for a deleted request nothing else is left that does.
 */
import { formatRequestNumber } from '@/lib/requests';

/**
 * The number of the request or task an event is about, as it's shown
 * elsewhere.
 *
 * @param details - The event's details.
 * @param requestPrefix - The prefix request numbers are shown with.
 * @returns E.g. "AD-142" or "ABC-1", or `null` when the event names none.
 */
export default function auditReference(
  details: Record<string, unknown>,
  requestPrefix: string,
): string | null {
  if (typeof details.request === 'number') {
    return formatRequestNumber(requestPrefix, details.request);
  }
  return typeof details.task === 'string' ? details.task : null;
}
