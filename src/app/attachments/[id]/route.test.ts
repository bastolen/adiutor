/**
 * @file Tests for serving an attached file: a download under its name that
 * nothing sniffs or embeds elsewhere, kept only by the reader's browser,
 * which asks before each use and gets `304` without the storage being read;
 * "not found" for anything the reader may not have, whatever copy the
 * browser kept; a part of it for a range (`206`, or `416` past its end), the
 * whole of it for a copy from before; and an unavailable storage told by its
 * kind only. A read whose browser goes away is cancelled.
 * @vitest-environment node
 */
import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadAttachment } from '@/server/attachment-access';
import type { AttachmentToServe } from '@/server/attachments';
import { getActor } from '@/server/authz';
import { StorageError } from '@/server/storage';

import { GET } from './route';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.test', env: {} }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn(async () => ({ id: 'user-id' })) }));
vi.mock('@/server/attachment-access', () => ({ loadAttachment: vi.fn() }));

/** An attachment's ID. */
const ID = '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a';

/** Its entity tag. */
const ETAG = `"${ID}"`;

/**
 * Asks for a file, as a browser does.
 *
 * @param ifNoneMatch - The tag of the copy the browser kept, if any.
 * @param signal - Aborted once the browser goes away.
 * @returns The answer.
 */
function download(ifNoneMatch?: string, signal = new AbortController().signal) {
  const headers = new Headers(ifNoneMatch === undefined ? {} : { 'If-None-Match': ifNoneMatch });
  return GET({ headers, signal } as NextRequest, { params: Promise.resolve({ id: ID }) });
}

/**
 * Asks for a part of a file, as a video player does.
 *
 * @param headers - The request's headers: its `Range`, and maybe `If-Range` or `If-None-Match`.
 * @param signal - Aborted once the browser goes away.
 * @returns The answer.
 */
function ask(headers: Record<string, string>, signal = new AbortController().signal) {
  return GET({ headers: new Headers(headers), signal } as NextRequest, {
    params: Promise.resolve({ id: ID }),
  });
}

/**
 * A stored file's bytes that never end, noting when its read is cancelled.
 *
 * @returns The bytes, and what's called when they're cancelled.
 */
function endlessBytes() {
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    /**
     * Gives another piece.
     *
     * @param controller - The stream's controller.
     */
    pull(controller) {
      controller.enqueue(new TextEncoder().encode('%PDF'));
    },
    cancel: cancelled,
  });
  return { body, cancelled };
}

/**
 * A file the reader may download, as `loadAttachment` gives it.
 *
 * @param readFile - What reading it from the storage gives.
 * @returns The file.
 */
function servable(
  readFile: AttachmentToServe['readFile'] = vi.fn(async () => ({
    body: new Response('%PDF-1.7').body ?? new ReadableStream(),
    size: 8,
  })),
): AttachmentToServe {
  return {
    name: 'Café menu.pdf',
    contentType: 'application/pdf',
    readFile,
    readFilePart: vi.fn(async (range) =>
      'suffix' in range || range.start >= 8
        ? { unsatisfiable: true as const, total: 8 }
        : {
            body:
              new Response('%PDF-1.7'.slice(range.start, (range.end ?? 7) + 1)).body ??
              new ReadableStream(),
            start: range.start,
            end: range.end ?? 7,
            total: 8,
          },
    ),
    hasPreview: true,
    readPreview: vi.fn(),
    readPage: vi.fn(),
  };
}

beforeEach(() => {
  vi.mocked(loadAttachment).mockReset();
});

describe('GET /attachments/[id]', () => {
  it('serves the file as a download under its name, kept privately and checked each time', async () => {
    vi.mocked(loadAttachment).mockResolvedValue(servable());

    const response = await download();

    expect(loadAttachment).toHaveBeenCalledExactlyOnceWith(
      { name: 'app context' },
      { id: 'user-id' },
      ID,
    );
    expect(getActor).toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('%PDF-1.7');
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition':
        'attachment; filename="Cafe menu.pdf"; filename*=UTF-8\'\'Caf%C3%A9%20menu.pdf',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      etag: ETAG,
      'cache-control': 'private, no-cache',
    });
  });

  it.each([ETAG, `W/${ETAG}`, `"another", ${ETAG}`])(
    'answers 304 to a browser whose copy is the file (%s), without reading the storage',
    async (ifNoneMatch) => {
      const file = servable();
      vi.mocked(loadAttachment).mockResolvedValue(file);

      const response = await download(ifNoneMatch);

      // The reader is checked all the same.
      expect(loadAttachment).toHaveBeenCalledOnce();
      expect(file.readFile).not.toHaveBeenCalled();
      expect(response.status).toBe(304);
      expect(response.body).toBeNull();
      expect(Object.fromEntries(response.headers)).toEqual({
        etag: ETAG,
        'cache-control': 'private, no-cache',
        'x-content-type-options': 'nosniff',
        'cross-origin-resource-policy': 'same-origin',
        'accept-ranges': 'bytes',
      });
    },
  );

  it('serves the file to a browser whose copy is another one', async () => {
    const file = servable();
    vi.mocked(loadAttachment).mockResolvedValue(file);

    const response = await download('"0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3b"');

    expect(response.status).toBe(200);
    expect(file.readFile).toHaveBeenCalledOnce();
  });

  it('answers 404 for a file the reader may not have, or that isn’t there, whatever the browser kept', async () => {
    vi.mocked(loadAttachment).mockResolvedValue(null);
    for (const ifNoneMatch of [undefined, ETAG]) {
      // eslint-disable-next-line no-await-in-loop -- One answer at a time, each checked.
      const response = await download(ifNoneMatch);
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('etag')).toBeNull();
    }
  });

  it('answers 404 for a file the storage doesn’t have', async () => {
    vi.mocked(loadAttachment).mockResolvedValue(servable(async () => null));
    const response = await download();
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 503 when the storage fails, logging only its kind', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadAttachment).mockResolvedValue(
      servable(async () => {
        throw new StorageError('timed_out');
      }),
    );
    const response = await download();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(error).toHaveBeenCalledWith(
      'An attachment could not be read from the storage:',
      'timed_out',
    );
    error.mockRestore();
  });

  it('serves a part of the file for a range, as a video player asks for one', async () => {
    const file = servable();
    vi.mocked(loadAttachment).mockResolvedValue(file);

    const response = await ask({ Range: 'bytes=0-3' });

    expect(response.status).toBe(206);
    expect(await response.text()).toBe('%PDF');
    expect(file.readFile).not.toHaveBeenCalled();
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-range': 'bytes 0-3/8',
      'accept-ranges': 'bytes',
      'content-type': 'application/pdf',
      etag: ETAG,
      'cache-control': 'private, no-cache',
    });
  });

  it('answers 416 for a part past the end, saying how long the file is', async () => {
    vi.mocked(loadAttachment).mockResolvedValue(servable());
    const response = await ask({ Range: 'bytes=8-' });
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */8');
  });

  it('serves the whole file for a copy from before, or several ranges', async () => {
    const asked: Record<string, string>[] = [
      { Range: 'bytes=0-3', 'If-Range': '"another"' },
      { Range: 'bytes=0-1,4-5' },
    ];
    for (const headers of asked) {
      vi.mocked(loadAttachment).mockResolvedValue(servable());
      // eslint-disable-next-line no-await-in-loop -- One answer at a time, each checked.
      const response = await ask(headers);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-range')).toBeNull();
    }
  });

  it('checks the copy the browser kept before any range', async () => {
    const file = servable();
    vi.mocked(loadAttachment).mockResolvedValue(file);
    const response = await ask({ Range: 'bytes=0-3', 'If-None-Match': ETAG });
    expect(response.status).toBe(304);
    expect(file.readFilePart).not.toHaveBeenCalled();
  });

  it('stops reading the file from the storage once its browser goes away', async () => {
    const { body, cancelled } = endlessBytes();
    vi.mocked(loadAttachment).mockResolvedValue(servable(vi.fn(async () => ({ body, size: 8 }))));
    const browser = new AbortController();

    const response = await download(undefined, browser.signal);
    expect(response.status).toBe(200);
    expect(cancelled).not.toHaveBeenCalled();
    browser.abort();

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
  });

  it('stops reading a part at once when its browser went before it came', async () => {
    const { body, cancelled } = endlessBytes();
    const file = servable();
    vi.mocked(file.readFilePart).mockResolvedValue({ body, start: 0, end: 3, total: 8 });
    vi.mocked(loadAttachment).mockResolvedValue(file);
    const browser = new AbortController();
    browser.abort();

    const response = await ask({ Range: 'bytes=0-3' }, browser.signal);
    expect(response.status).toBe(206);

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
  });

  it('answers HEAD with the headers alone, reading nothing from the storage', async () => {
    const file = servable();
    vi.mocked(loadAttachment).mockResolvedValue(file);

    const response = await GET(
      { method: 'HEAD', headers: new Headers({ Range: 'bytes=0-3' }) } as NextRequest,
      { params: Promise.resolve({ id: ID }) },
    );

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe(ETAG);
    expect(file.readFile).not.toHaveBeenCalled();
    expect(file.readFilePart).not.toHaveBeenCalled();
  });
});
