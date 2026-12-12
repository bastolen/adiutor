/**
 * @file `GET /api/v1/requests` (decision 0081): a page of the requests the
 * access token's owner may read, filtered and sorted as the list page does.
 * `POST` raises one as the owner (decision 0082), with the `write` scope.
 */
import { raiseBodySchema, raiseThroughApi, readRequestList } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../_lib/body';
import { apiRoute, created } from '../_lib/handler';

/** Answers with a page of requests (`requestListSchema`). */
export const GET = apiRoute('read', ({ actor }, request) =>
  readRequestList(appContext, actor, new URL(request.url)),
);

/**
 * Raises a request as the token's owner, marked "via the API" (decision
 * 0082); sent again with its `Idempotency-Key`, it counts once.
 */
export const POST = apiRoute(
  'write',
  async ({ actor }, request, _params, hooks) => {
    const raised = await raiseThroughApi(
      appContext,
      actor,
      await readJsonBody(request, raiseBodySchema),
      hooks,
    );
    return created(raised.answer, raised.location);
  },
  { idempotent: true },
);
