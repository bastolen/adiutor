/**
 * @file `GET /api/v1/request-types` (decision 0081): every request type,
 * archived ones too, in their order, with the starting priority only for
 * the staff, as the services give it.
 */
import appContext from '@/server/app-context';
import { listRequestTypes } from '@/server/requests';

import { apiRoute } from '../_lib/handler';

/** Answers with the types (`requestTypesSchema`). */
export const GET = apiRoute('read', async ({ actor }) => {
  const types = await listRequestTypes(appContext, actor);
  return {
    data: types.map(({ key, name, description, archived, startingPriority }) => ({
      key,
      name,
      description,
      archived,
      ...(startingPriority !== null && { startingPriority }),
    })),
  };
});
