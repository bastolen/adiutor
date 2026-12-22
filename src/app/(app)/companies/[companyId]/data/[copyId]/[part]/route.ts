/**
 * @file A part of a copy of a company's data (decision 0102), served at
 * `/companies/<company>/data/<copy>/<part>` as a ZIP that's written while
 * it's sent. The service checks the reader's rights, their confirmation with
 * a second step and the copy's 7 days for every download. Without a recent
 * confirmation this sends them to the step-up page and back to the Data tab;
 * any other refusal brings them back there too, which says why (and is the
 * 404 page for someone who may not see it).
 */
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';

import attachmentDisposition from '@/lib/request/content-disposition';
import confirmChangeUrl from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { type CopyDownload, openCompanyCopy } from '@/server/company-copy';
import { ServiceError } from '@/server/errors';
import { StorageError } from '@/server/storage';

import { type DownloadRefusal, REFUSED_PARAM } from '../../refusals';

/** How long a download may take on Vercel, in seconds; elsewhere nothing limits it. */
export const maxDuration = 300;

/**
 * Finds the reason the Data tab gives for an error.
 *
 * @param error - What the service threw.
 * @returns The reason, or `null` when it isn't a refusal.
 */
function refusalOf(error: unknown): DownloadRefusal | null {
  if (error instanceof StorageError) {
    return 'storage';
  }
  if (!(error instanceof ServiceError)) {
    return null;
  }
  switch (error.code) {
    case 'not_found':
    case 'forbidden':
      return 'gone';
    case 'signed_in_as':
      return 'signedInAs';
    case 'rate_limited':
      return 'tooMany';
    default:
      return null;
  }
}

/**
 * Serves a part as a download.
 *
 * @param request - The request, whose signal stops the ZIP when the browser goes away.
 * @param context - The route's parameters: the company, the copy and the part.
 * @returns The ZIP, or a redirect to the step-up page or the Data tab.
 */
export async function GET(
  request: NextRequest,
  context: RouteContext<'/companies/[companyId]/data/[copyId]/[part]'>,
): Promise<Response> {
  const actor = await getActor();
  const { companyId, copyId, part } = await context.params;
  const page = `/companies/${encodeURIComponent(companyId)}/data`;
  let download: CopyDownload;
  try {
    download = await openCompanyCopy(appContext, actor, { company: companyId, copy: copyId, part });
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'confirmation_required') {
      redirect(confirmChangeUrl(`${page}#company-copies`));
    }
    const refusal = refusalOf(error);
    if (refusal === null) {
      throw error;
    }
    redirect(`${page}?${REFUSED_PARAM}=${refusal}`);
  }
  return new Response(download.stream(request.signal), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': attachmentDisposition(download.filename),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}

/**
 * Refuses to answer for a download without making it: Next.js would run
 * {@link GET}, which records it.
 *
 * @returns `405`.
 */
export function HEAD(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'GET' } });
}
