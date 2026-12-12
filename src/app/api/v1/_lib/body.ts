/**
 * @file The body of a call that changes something through the API
 * (decision 0082): JSON only (`Content-Type: application/json`, else 415),
 * read up to {@link MAX_BODY_BYTES} (else 413) before it's parsed, then
 * checked with the route's schema (a `ZodError`, answered as 400). The
 * services check everything again.
 */
import type { z } from 'zod';

import { ApiProblem } from './problem';

/** The largest body a change takes, in bytes: room for a long text in Markdown and its fields. */
export const MAX_BODY_BYTES = 64 * 1024;

/**
 * Whether a `Content-Type` header says JSON, with or without parameters
 * such as `charset=utf-8`.
 *
 * @param header - The header, or `null` without one.
 * @returns Whether it's `application/json`.
 */
function isJson(header: string | null): boolean {
  return header?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

/**
 * Reads a body as text, refusing it as soon as it's larger than the limit,
 * whatever its `Content-Length` says.
 *
 * @param request - The call.
 * @param limit - The most bytes it may hold.
 * @returns The body as text.
 * @throws {ApiProblem} `payload_too_large` past the limit.
 */
export async function readBodyText(request: Request, limit = MAX_BODY_BYTES): Promise<string> {
  const tooLarge = new ApiProblem('payload_too_large', 'errors.api.tooLarge', {
    limit: limit / 1024,
  });
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    throw tooLarge;
  }
  if (!request.body) {
    return '';
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- a stream is read one chunk after the other
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > limit) {
      // The rest is never read.
      // eslint-disable-next-line no-await-in-loop -- the loop ends here
      await reader.cancel();
      throw tooLarge;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * Reads a change's body: JSON within the limit, as the route's schema says.
 *
 * @param request - The call.
 * @param schema - What the body must be.
 * @param limit - The most bytes it may hold.
 * @returns The body, checked.
 * @throws {ApiProblem} `unsupported_media_type` when it isn't sent as JSON,
 *   `payload_too_large` past the limit, `invalid` when it isn't valid JSON.
 * @throws {ZodError} When it isn't what the schema says.
 */
export async function readJsonBody<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  limit = MAX_BODY_BYTES,
): Promise<z.infer<Schema>> {
  if (!isJson(request.headers.get('content-type'))) {
    throw new ApiProblem('unsupported_media_type', 'errors.api.mediaType');
  }
  const text = await readBodyText(request, limit);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiProblem('invalid', 'errors.api.json');
  }
  return schema.parse(parsed);
}
