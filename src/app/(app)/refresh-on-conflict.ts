/**
 * @file Lets the server actions that change something from what the page
 * showed (a request's status, its details, a text, logged time) refresh the
 * page when the service refuses because someone changed it meanwhile
 * (`conflict`), so the page then shows it as it is, instead of running into
 * the same refusal again. A change from a dialog that keeps the values it
 * opened with (`keptFields`) refuses with the dialog's own words.
 */
import { refresh } from 'next/cache';

import { type ErrorMessageKey, ServiceError } from '@/server/errors';

/**
 * Runs an action's change; when the service refuses it because what it
 * changes changed meanwhile, refreshes the page, then refuses all the same (the
 * action's result says why). For a change from a dialog that keeps the values
 * it opened with (`keptFields`), pass `inDialog`: the refusal then says to
 * close the dialog, since pressing again is refused again.
 *
 * @param change - The service call that makes the change.
 * @param inDialog - The message to refuse a conflict with instead, for a change from such a dialog.
 * @returns What the change returned.
 */
export default async function refreshOnConflict<T>(
  change: Promise<T>,
  inDialog?: ErrorMessageKey,
): Promise<T> {
  try {
    return await change;
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'conflict') {
      refresh();
      if (inDialog) {
        throw new ServiceError('conflict', inDialog);
      }
    }
    throw error;
  }
}
