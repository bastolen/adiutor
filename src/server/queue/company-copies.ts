/**
 * @file The queued jobs of the copies of companies' data (decision 0102):
 * making one, a step per job (`src/server/company-copy/make.ts`), and the
 * email to whoever asked once it's ready or was given up. Their payloads hold
 * the copy's ID only.
 */
import { z } from 'zod';

import { defineQueuedKind } from './define';

/** Making a copy: one step, which queues the next. */
export const companyCopyJob = defineQueuedKind({
  name: 'company-copy',
  payload: z.object({
    /** The copy, whose row says where to go on. */
    copyId: z.uuid(),
  }),
});

/** The email that a copy is ready, or couldn't be made. */
export const companyCopyFinishedJob = defineQueuedKind({
  name: 'company-copy-finished',
  payload: z.object({
    /** The copy, whose row says how it ended. */
    copyId: z.uuid(),
  }),
});
