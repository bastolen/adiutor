/**
 * @file `GET /api/v1/companies/{company}/hours` (decision 0081): a company's
 * reserved hours, by its ID or URL name, as its Hours tab shows them to the
 * access token's owner.
 */
import { readCompanyHours } from '@/server/api';
import appContext from '@/server/app-context';

import { apiRoute } from '../../../_lib/handler';

/** Answers with the reserved hours (`companyHoursSchema`). */
export const GET = apiRoute<{ company: string }>('read', ({ actor }, _request, { company }) =>
  readCompanyHours(appContext, actor, company),
);
