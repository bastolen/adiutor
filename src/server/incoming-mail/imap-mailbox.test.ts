/**
 * @file Tests for the mailbox's helpers: the time limit that closes the
 * connection, and the folder mails move to, created when it's missing.
 */
import type { ImapFlow } from 'imapflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FOLDER_REFUSED_CODE, PROCESSED_FOLDER } from '@/lib/incoming-mail';

import { ensureProcessedFolder, withinTimeLimit } from './imap-mailbox';

vi.mock('imapflow', () => ({ ImapFlow: vi.fn() }));

/**
 * A fake client with only what the helpers use.
 *
 * @param mailboxCreate - What creating a folder does.
 * @returns The client, and its calls to look at.
 */
function fakeClient(mailboxCreate: () => Promise<unknown> = () => Promise.resolve({})) {
  const create = vi.fn(mailboxCreate);
  const close = vi.fn();
  const client = { mailboxCreate: create, close } as unknown as ImapFlow;
  return { client, create, close };
}

describe('ensureProcessedFolder', () => {
  it('creates the folder, and passes when it already exists', async () => {
    const { client, create } = fakeClient();

    await expect(ensureProcessedFolder(client)).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledWith(PROCESSED_FOLDER);
  });

  it('names a refusal by its code, never the server’s reply', async () => {
    const { client } = fakeClient(() =>
      Promise.reject(Object.assign(new Error('secret server reply'), { responseStatus: 'NO' })),
    );

    const error = await ensureProcessedFolder(client).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: FOLDER_REFUSED_CODE });
    expect((error as Error).message).not.toContain('secret server reply');
  });

  it('names a BAD reply the same way', async () => {
    const { client } = fakeClient(() =>
      Promise.reject(Object.assign(new Error('bad'), { responseStatus: 'BAD' })),
    );

    await expect(ensureProcessedFolder(client)).rejects.toMatchObject({
      code: FOLDER_REFUSED_CODE,
    });
  });

  it('rethrows any other error as it is', async () => {
    const failure = Object.assign(new Error('down'), { code: 'ECONNRESET' });
    const { client } = fakeClient(() => Promise.reject(failure));

    await expect(ensureProcessedFolder(client)).rejects.toBe(failure);
  });
});

describe('withinTimeLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns what the work returned, without closing the client', async () => {
    const { client, close } = fakeClient();

    await expect(withinTimeLimit(client, () => Promise.resolve('done'), 1000)).resolves.toBe(
      'done',
    );
    await vi.advanceTimersByTimeAsync(2000);

    expect(close).not.toHaveBeenCalled();
  });

  it('rethrows what the work threw', async () => {
    const { client } = fakeClient();
    const failure = new Error('failed');

    await expect(withinTimeLimit(client, () => Promise.reject(failure), 1000)).rejects.toBe(
      failure,
    );
  });

  it('closes the client and fails with ETIMEOUT when the time runs out', async () => {
    const { client, close } = fakeClient();
    const outcome = withinTimeLimit(client, () => new Promise<never>(() => {}), 1000).catch(
      (caught: unknown) => caught,
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(await outcome).toMatchObject({ code: 'ETIMEOUT' });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
