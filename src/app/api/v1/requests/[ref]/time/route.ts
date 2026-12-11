/**
 * @file `GET /api/v1/requests/{ref}/time` (decision 0081): the time logged
 * on a request, as its page shows it to the access token's owner.
 */
import { readRequestTime } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../../../_lib/handler';

/** Answers with the time (`requestTimeSchema`). */
export const GET = apiRoute<{ ref: string }>('read', ({ actor }, _request, { ref }) =>
  readRequestTime(appContext, actor, ref),
);
