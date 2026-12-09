/**
 * @file Health check at `/api/health`, for load balancers, container
 * platforms (the Docker image's `HEALTHCHECK`) and uptime monitors. Public, so
 * it works signed out (`PUBLIC_PATHS` in `src/proxy.ts`): `200
 * {"status":"ok"}` when the database answers and has every migration applied,
 * `503 {"status":"unavailable"}` otherwise (see `src/server/health.ts`).
 * Which build runs (a release's `version`, or a development build's short
 * `commit`, never both) is added for everyone when the operator sets
 * `HEALTH_SHOWS_VERSION=true`, and otherwise only for a signed-in staff Admin
 * (decision 0067). Never cached.
 */
import { connection } from 'next/server';

import { db } from '@/db';
import type { BuildInfo } from '@/lib/build-info';
import { env } from '@/lib/env';
import { buildInfo, buildInfoFor } from '@/server/build-info';
import errorCode from '@/server/error-code';
import { isHealthy } from '@/server/health';

/**
 * Which build runs, for this request: for everyone when the operator
 * chose so, otherwise for a staff Admin's session. The session is only read
 * while the database answers, and a session that can't be read counts as
 * none, so a cookie never changes the status.
 *
 * @param healthy - Whether the app is healthy.
 * @returns The version or commit, or `null` when this request doesn't get them.
 */
async function versionToShow(healthy: boolean): Promise<BuildInfo | null> {
  if (env.HEALTH_SHOWS_VERSION === 'true') {
    return buildInfo();
  }
  if (!healthy) {
    return null;
  }
  try {
    // Loaded only here, so a probe never depends on the sign-in code: if it can't load, the
    // answer is the status alone.
    const { getOptionalActor } = await import('@/server/authz');
    return buildInfoFor(await getOptionalActor());
  } catch (error) {
    const code = errorCode(error);
    // eslint-disable-next-line no-console -- Tells the operator why; the code only, never the message.
    console.warn(`Health check: couldn't read the session${code ? ` (${code})` : ''}.`);
    return null;
  }
}

/**
 * Reports whether the app is healthy, with which build runs for those who may see it.
 *
 * @returns The status, as JSON.
 */
export async function GET(): Promise<Response> {
  // Always at request time: a status from the build would say nothing.
  await connection();
  const healthy = await isHealthy(db);
  const version = await versionToShow(healthy);
  return Response.json(
    { status: healthy ? 'ok' : 'unavailable', ...version },
    { status: healthy ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
