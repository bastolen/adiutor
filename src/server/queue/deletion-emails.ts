/**
 * @file The queued email that tells a staff Admin that another one planned
 * to delete a project or a company for good (`deletion-planned`, decisions
 * 0100 and 0104), one job per staff Admin
 * (`tellStaffAdminsOfPlannedDeletion` in
 * `src/server/planned-deletion-notice.ts`). Its payload holds IDs only;
 * names, addresses and the date are read when it's sent.
 */
import { z } from 'zod';

import { defineQueuedKind } from './define';

/** The "a deletion was planned" email to one staff Admin. */
export const deletionPlannedJob = defineQueuedKind({
  name: 'deletion-planned',
  // The one warning before something is gone for good, so nobody may silence it.
  pausable: false,
  payload: z.object({
    /** The staff Admin to tell. */
    recipientId: z.uuid(),
    /** The planned deletion, whose row goes when it's cancelled. */
    deletionId: z.uuid(),
  }),
});

/** What a `deletion-planned` job is about. */
export type DeletionPlannedPayload = z.infer<typeof deletionPlannedJob.payload>;
