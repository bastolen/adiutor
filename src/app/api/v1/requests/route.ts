/**
 * @file `GET /api/v1/requests` (decision 0081): a page of the requests the
 * access token's owner may read, filtered and sorted as the list page does.
 */
import { readRequestList } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../_lib/handler';

/** Answers with a page of requests (`requestListSchema`). */
export const GET = apiRoute('read', ({ actor }, request) =>
  readRequestList(appContext, actor, new URL(request.url)),
);
