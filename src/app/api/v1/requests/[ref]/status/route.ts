/**
 * @file `POST /api/v1/requests/{ref}/status`: a change of a request's status, as
 * its page makes one, by the token's owner and marked "via the API"
 * (decision 0082). Needs the `write` scope.
 */
import { changeStatusThroughApi, statusBodySchema } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../_lib/body';
import { apiRoute, ok } from '../../../_lib/handler';

/** Changes the status; with `from`, only while the request still has it. */
export const POST = apiRoute<{ ref: string }>('write', async ({ actor }, request, { ref }) =>
  ok(
    await changeStatusThroughApi(
      appContext,
      actor,
      ref,
      await readJsonBody(request, statusBodySchema),
    ),
  ),
);
