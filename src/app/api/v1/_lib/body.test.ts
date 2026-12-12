/**
 * @file Tests for the body of a change through the API: JSON only, within
 * its limit, as the route's schema says.
 */
import { describe, expect, it } from 'vitest';
import { z, ZodError } from 'zod';

import { readJsonBody } from './body';
import { ApiProblem } from './problem';

/** What the tests' route takes. */
const SCHEMA = z.object({ body: z.string() });

/**
 * A call with a body.
 *
 * @param body - What it sends.
 * @param headers - Its headers.
 * @returns The call.
 */
function sent(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request('https://adiutor.test/api/v1/requests/1/replies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  });
}

describe('readJsonBody', () => {
  it('reads JSON, also with a charset', async () => {
    await expect(readJsonBody(sent('{"body":"Thanks"}'), SCHEMA)).resolves.toEqual({
      body: 'Thanks',
    });
    await expect(
      readJsonBody(
        sent('{"body":"Thanks"}', { 'Content-Type': 'application/json; charset=utf-8' }),
        SCHEMA,
      ),
    ).resolves.toEqual({ body: 'Thanks' });
  });

  it('refuses a body that isn’t sent as JSON', async () => {
    await expect(
      readJsonBody(sent('body=Thanks', { 'Content-Type': 'text/plain' }), SCHEMA),
    ).rejects.toMatchObject({ code: 'unsupported_media_type' });
    const bare = new Request('https://adiutor.test/api/v1/requests', {
      method: 'POST',
      body: '{"body":"Thanks"}',
    });
    bare.headers.delete('content-type');
    await expect(readJsonBody(bare, SCHEMA)).rejects.toBeInstanceOf(ApiProblem);
  });

  it('refuses a body past the limit, whatever its length says', async () => {
    const large = JSON.stringify({ body: 'x'.repeat(200) });

    await expect(readJsonBody(sent(large), SCHEMA, 100)).rejects.toMatchObject({
      code: 'payload_too_large',
      values: { limit: 100 / 1024 },
    });
    await expect(
      readJsonBody(sent(large, { 'Content-Length': '10' }), SCHEMA, 100),
    ).rejects.toMatchObject({ code: 'payload_too_large' });
    await expect(
      readJsonBody(sent('{"body":"Thanks"}', { 'Content-Length': '999999' }), SCHEMA, 100),
    ).rejects.toMatchObject({ code: 'payload_too_large' });
  });

  it('refuses a body that isn’t JSON, and one the schema doesn’t take', async () => {
    await expect(readJsonBody(sent('{"body":'), SCHEMA)).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.api.json',
    });
    await expect(readJsonBody(sent(''), SCHEMA)).rejects.toMatchObject({ code: 'invalid' });
    await expect(readJsonBody(sent('{"body":1}'), SCHEMA)).rejects.toBeInstanceOf(ZodError);
  });
});
