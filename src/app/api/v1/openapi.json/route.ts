/**
 * @file `GET /api/v1/openapi.json` (decision 0081): the OpenAPI description
 * of the API, without a token: it describes only what the API answers. While
 * the API is off it's not found, so it doesn't tell anyone there is one.
 */
import { connection } from 'next/server';

import { openApiDocument, readApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';

/**
 * Answers with the description.
 *
 * @returns The answer.
 */
export async function GET(): Promise<Response> {
  await connection();
  if (!(await readApiEnabled(appContext.db))) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return Response.json(openApiDocument(appContext.baseUrl.replace(/\/$/, '')), {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
