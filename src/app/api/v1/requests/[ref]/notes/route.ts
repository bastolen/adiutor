/**
 * @file `POST /api/v1/requests/{ref}/notes`: an internal note on a request, which
 * only the staff read, by the token's owner and marked "via the API"
 * (decision 0082). Needs the `write` scope.
 */
import { addNoteThroughApi, noteBodySchema } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../_lib/body';
import { apiRoute, created } from '../../../_lib/handler';

/**
 * Adds the note; the answer has no body, as the history shows it. Sent again
 * with its `Idempotency-Key`, it counts once.
 */
export const POST = apiRoute<{ ref: string }>(
  'write',
  async ({ actor }, request, { ref }, hooks) => {
    await addNoteThroughApi(
      appContext,
      actor,
      ref,
      await readJsonBody(request, noteBodySchema),
      hooks,
    );
    return created();
  },
  { idempotent: true },
);
