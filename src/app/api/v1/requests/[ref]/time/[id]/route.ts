/**
 * @file `PATCH` and `DELETE /api/v1/requests/{ref}/time/{id}`: correcting or
 * removing logged time, as the request's page does, by the token's owner
 * and marked "via the API" (decision 0082). Both need the `write` scope and
 * the version the caller read, so a change made meanwhile isn't lost.
 */
import { z } from 'zod';

import { changeTimeBodySchema, changeTimeThroughApi, removeTimeThroughApi } from '@/server/api';
import appContext from '@/server/app-context';

import { readJsonBody } from '../../../../_lib/body';
import { apiRoute, noContent } from '../../../../_lib/handler';

/** The `version` parameter of a removal: a whole number, which can't be left out. */
const versionParam = z
  .string()
  .regex(/^\d{1,9}$/, { error: 'Give version as the whole number /time gave.' })
  .transform(Number);

/** Corrects the time; what the body leaves out stays as it is. */
export const PATCH = apiRoute<{ ref: string; id: string }>(
  'write',
  async ({ actor }, request, { ref, id }) =>
    changeTimeThroughApi(
      appContext,
      actor,
      ref,
      id,
      await readJsonBody(request, changeTimeBodySchema),
    ),
);

/** Removes the time, given the version the caller read (`?version=3`). */
export const DELETE = apiRoute<{ ref: string; id: string }>(
  'write',
  async ({ actor }, request, { ref, id }) => {
    const version = versionParam.parse(new URL(request.url).searchParams.get('version') ?? '');
    await removeTimeThroughApi(appContext, actor, ref, id, version);
    return noContent();
  },
);
