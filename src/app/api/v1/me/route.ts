/**
 * @file `GET /api/v1/me` (decision 0081): who the access token acts as and
 * what it may do until when.
 */
import { describeCaller } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../_lib/handler';

/** Answers with the caller (`meSchema`). */
export const GET = apiRoute('read', (caller) => describeCaller(appContext, caller));
