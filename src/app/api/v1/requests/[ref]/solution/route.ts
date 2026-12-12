/**
 * @file `POST /api/v1/requests/{ref}/solution`: an answer to the solution a
 * request waits for, approved or denied as its page does, by the token's
 * owner and marked "via the API" (decision 0082). Needs the `write` scope.
 */
import { answerSolutionThroughApi, solutionBodySchema } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../_lib/body';
import { apiRoute, ok } from '../../../_lib/handler';

/** Approves or denies the solution. */
export const POST = apiRoute<{ ref: string }>('write', async ({ actor }, request, { ref }) =>
  ok(
    await answerSolutionThroughApi(
      appContext,
      actor,
      ref,
      await readJsonBody(request, solutionBodySchema),
    ),
  ),
);
