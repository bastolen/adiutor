/**
 * @file Tells the other staff Admins that one of them planned to delete a
 * project (decision 0100) or a company (decision 0104) for good, so a
 * mistake, or a change made with a stolen session, is noticed while it can
 * still be cancelled. Nobody else is told. One queued email per staff Admin
 * (`deletion-planned`), read when it's sent by the module whose deletion it
 * is: a deletion that was cancelled meanwhile sends nothing.
 */
import { and, asc, eq, isNull, ne } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { user } from '@/db/schema';
import { PLATFORM_ADMIN_ROLE } from '@/lib/authz/roles';

import { deletionPlannedJob, queueJobs } from './queue';

/**
 * Queues the email to every active staff Admin but the one who planned it,
 * in the change's transaction, so it's sent once the change has committed
 * and never for one that rolled back.
 *
 * @param tx - The change's transaction.
 * @param planned - What was planned.
 * @param planned.deletionId - The planned deletion.
 * @param planned.byUserId - Who planned it.
 */
export async function tellStaffAdminsOfPlannedDeletion(
  tx: DatabaseTransaction,
  { deletionId, byUserId }: { deletionId: string; byUserId: string },
): Promise<void> {
  const recipients = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.platformRole, PLATFORM_ADMIN_ROLE),
        isNull(user.deactivatedAt),
        ne(user.id, byUserId),
      ),
    )
    .orderBy(asc(user.id));
  await queueJobs(
    tx,
    deletionPlannedJob,
    recipients.map(({ id: recipientId }) => ({ recipientId, deletionId })),
  );
}
