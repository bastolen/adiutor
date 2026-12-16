/**
 * @file `GET /.well-known/oauth-authorization-server` (decision 0086,
 * RFC 8414): the authorization server's metadata, so an OAuth library sets
 * itself up from Adiutor's address alone. While the API is off it's not
 * found, as the API's own description isn't.
 */
import { connection } from 'next/server';

import { readApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { oauthServerMetadata } from '@/server/oauth';

/**
 * Answers with the metadata.
 *
 * @returns The answer.
 */
export async function GET(): Promise<Response> {
  await connection();
  if (!(await readApiEnabled(appContext.db))) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return Response.json(oauthServerMetadata(appContext.baseUrl.replace(/\/$/, '')), {
    headers: { 'Cache-Control': 'public, max-age=300' },
  });
}
