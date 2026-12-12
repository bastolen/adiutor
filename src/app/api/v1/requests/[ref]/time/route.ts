/**
 * @file `GET /api/v1/requests/{ref}/time` (decision 0081): the time logged
 * on a request, as its page shows it to the access token's owner. `POST`
 * logs time as the owner (decision 0082), with the `write` scope.
 */
import { logTimeBodySchema, logTimeThroughApi, readRequestTime } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../_lib/body';
import { apiRoute, created } from '../../../_lib/handler';

/** Answers with the time (`requestTimeSchema`). */
export const GET = apiRoute<{ ref: string }>('read', ({ actor }, _request, { ref }) =>
  readRequestTime(appContext, actor, ref),
);

/**
 * Logs time worked on the request, marked "via the API"; sent again with its
 * `Idempotency-Key`, it counts once.
 */
export const POST = apiRoute<{ ref: string }>(
  'write',
  async ({ actor }, request, { ref }, hooks) =>
    created(
      await logTimeThroughApi(
        appContext,
        actor,
        ref,
        await readJsonBody(request, logTimeBodySchema),
        hooks,
      ),
    ),
  { idempotent: true },
);
