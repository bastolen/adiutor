/**
 * @file The reader's times (`reader-times.ts`) for async Server Components
 * and server actions, which can't call a hook.
 */
import { getFormatter } from 'next-intl/server';

import { type ReaderTimes, readerTimes } from './reader-times';

/**
 * Shows times to the reader of the current request.
 *
 * @returns The reader's times.
 */
export default async function getReaderTimes(): Promise<ReaderTimes> {
  return readerTimes(await getFormatter());
}
