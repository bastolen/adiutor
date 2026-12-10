/**
 * @file What the routes of the hours report's CSV files share
 * (`time/route.ts`, `bundles/route.ts`): the file as a download that no
 * cache keeps, and "not found" for a reader the files aren't for or while
 * logging time is off, as a page would be.
 */
import attachmentDisposition from '@/lib/request/content-disposition';
import { ServiceError } from '@/server/errors';

/** No cache keeps a file: it holds the staff's details and changes with every entry. */
const NO_STORE = 'private, no-store';

/**
 * A CSV file as a download.
 *
 * @param text - The file's text (`toCsv`).
 * @param filename - The name it's saved under.
 * @returns The response.
 */
export function csvResponse(text: string, filename: string): Response {
  return new Response(text, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': attachmentDisposition(filename),
      'Cache-Control': NO_STORE,
    },
  });
}

/**
 * Turns a refusal into "not found": a reader the files aren't for, or
 * logging time that's off, learns nothing more than that there's no file.
 * Any other error is thrown again.
 *
 * @param error - What the service threw.
 * @returns The response.
 * @throws {unknown} The error, when it isn't a refusal.
 */
export function refusedResponse(error: unknown): Response {
  if (error instanceof ServiceError && ['not_found', 'forbidden'].includes(error.code)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': NO_STORE } });
  }
  throw error;
}
