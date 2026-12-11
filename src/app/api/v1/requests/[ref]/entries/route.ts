/**
 * @file `GET /api/v1/requests/{ref}/entries` (decision 0081): a page of a
 * request's history, oldest first: every entry the access token's owner may
 * see, internal notes only for the staff.
 */
import { readRequestEntries } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../../../_lib/handler';

/** Answers with a page of entries (`entryListSchema`). */
export const GET = apiRoute<{ ref: string }>('read', ({ actor }, request, { ref }) =>
  readRequestEntries(appContext, actor, ref, new URL(request.url)),
);
