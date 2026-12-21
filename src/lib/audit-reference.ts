/**
 * @file What an audit event about deleting for good names by its number or
 * key: the request or task that was deleted, the one whose text lost an
 * earlier version (decision 0099), or the project whose deletion was
 * planned, cancelled or carried out (decision 0100). The audit log and a
 * user's recent activity show it, since nothing else is left that does.
 */
import { formatRequestNumber } from '@/lib/requests';

/**
 * The number of the request or task, or the key of the project, an event is
 * about, as it's shown elsewhere.
 *
 * @param details - The event's details.
 * @param requestPrefix - The prefix request numbers are shown with.
 * @returns E.g. "AD-142", "ABC-1" or "ABC", or `null` when the event names none.
 */
export default function auditReference(
  details: Record<string, unknown>,
  requestPrefix: string,
): string | null {
  if (typeof details.request === 'number') {
    return formatRequestNumber(requestPrefix, details.request);
  }
  if (typeof details.task === 'string') {
    return details.task;
  }
  return typeof details.projectKey === 'string' ? details.projectKey : null;
}
