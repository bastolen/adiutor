/**
 * @file `GET /api/v1/companies` (decision 0081): every company for the staff
 * who may see them, otherwise the companies the access token's owner
 * belongs to.
 */
import { readCompanies } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../_lib/handler';

/** Answers with a page of companies (`companyListSchema`). */
export const GET = apiRoute('read', ({ actor }, request) =>
  readCompanies(appContext, actor, new URL(request.url)),
);
