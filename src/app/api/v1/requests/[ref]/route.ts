/**
 * @file `GET /api/v1/requests/{ref}` (decision 0081): one request, by its
 * number (`AD-142` or `142`) or ID, as its page shows it to the access
 * token's owner.
 */
import { readRequest } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../../_lib/handler';

/** Answers with the request (`requestSchema`). */
export const GET = apiRoute<{ ref: string }>('read', ({ actor }, _request, { ref }) =>
  readRequest(appContext, actor, ref),
);
