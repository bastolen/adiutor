/**
 * @file `POST /api/v1/requests/{ref}/replies`: a reply to a request, as its
 * page sends one, by the token's owner and marked "via the API" (decision
 * 0082). Needs the `write` scope.
 */
import { replyBodySchema, replyThroughApi } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../_lib/body';
import { apiRoute, created } from '../../../_lib/handler';

/**
 * Replies to the request, with a status or as the solution; sent again with its
 * `Idempotency-Key`, it counts once.
 */
export const POST = apiRoute<{ ref: string }>(
  'write',
  async ({ actor }, request, { ref }, hooks) =>
    created(
      await replyThroughApi(
        appContext,
        actor,
        ref,
        await readJsonBody(request, replyBodySchema),
        hooks,
      ),
    ),
  { idempotent: true },
);
