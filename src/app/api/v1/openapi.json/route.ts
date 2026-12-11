/**
 * @file `GET /api/v1/openapi.json` (decision 0081): the OpenAPI description
 * of the API, without a token: it describes only what the API answers.
 */
import { connection } from 'next/server';

import { openApiDocument } from '@/server/api';
import appContext from '@/server/app-context';

/**
 * Answers with the description.
 *
 * @returns The answer.
 */
export async function GET(): Promise<Response> {
  await connection();
  return Response.json(openApiDocument(appContext.baseUrl.replace(/\/$/, '')), {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
