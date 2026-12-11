/**
 * @file Tests for the mailbox's helpers: the time limit that closes the
 * connection, the folder mails move to, created when it's missing, and the
 * mailbox as the job reads it (listing the oldest mails, reading one up to
 * the limit, moving it, closing), against a fake imapflow client.
 */
import { ImapFlow } from 'imapflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FOLDER_REFUSED_CODE, PROCESSED_FOLDER } from '@/lib/incoming-mail';

import { ensureProcessedFolder, openImapMailbox, withinTimeLimit } from './imap-mailbox';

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
  it('creates the folder, and passes when it already exists, with its path as the server names it', async () => {
    const { client, create } = fakeClient(() =>
      Promise.resolve({ path: 'INBOX.Processed', created: false }),
    );

    await expect(ensureProcessedFolder(client)).resolves.toBe('INBOX.Processed');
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

describe('openImapMailbox', () => {
  /** The mailbox the tests open. */
  const config = {
    host: 'imap.adiutor.test',
    port: 993,
    security: 'tls',
    username: 'replies@adiutor.test',
    password: 'secret-password',
    replyAddress: 'support@adiutor.test',
  } as const;

  /**
   * A fake client for the job's reading, which `new ImapFlow()` gives.
   *
   * @param overrides - What some of its calls do instead.
   * @returns The client's calls, to look at.
   */
  function fakeServer(overrides: Record<string, unknown> = {}) {
    const calls = {
      connect: vi.fn(() => Promise.resolve()),
      mailboxCreate: vi.fn(() => Promise.resolve({ path: 'INBOX.Processed', created: false })),
      mailboxOpen: vi.fn(() => Promise.resolve({})),
      search: vi.fn(() => Promise.resolve([9, 3, 5, 1])),
      fetchAll: vi.fn((range: string) =>
        Promise.resolve(range.split(',').map((uid) => ({ uid: Number(uid), size: 100 }))),
      ),
      fetchOne: vi.fn(() => Promise.resolve({ uid: 3, source: Buffer.from('mail') })),
      messageMove: vi.fn(() => Promise.resolve({ path: 'INBOX', destination: 'INBOX.Processed' })),
      logout: vi.fn(() => Promise.resolve()),
      close: vi.fn(),
      on: vi.fn(),
      ...overrides,
    };
    // eslint-disable-next-line prefer-arrow-callback -- `new ImapFlow()` needs a function it can construct, which an arrow function isn't.
    vi.mocked(ImapFlow).mockImplementation(function fakeImapFlow() {
      return calls as unknown as ImapFlow;
    });
    return calls;
  }

  it('signs in, makes sure the folder exists and opens the inbox, logging nothing', async () => {
    const server = fakeServer();

    await openImapMailbox(config);

    expect(ImapFlow).toHaveBeenCalledWith(expect.objectContaining({ logger: false }));
    expect(server.connect).toHaveBeenCalled();
    expect(server.mailboxCreate).toHaveBeenCalledWith(PROCESSED_FOLDER);
    expect(server.mailboxOpen).toHaveBeenCalledWith('INBOX');
  });

  it('closes the connection and fails when it can’t open the mailbox', async () => {
    const failure = Object.assign(new Error('refused'), { authenticationFailed: true });
    const server = fakeServer({ connect: vi.fn(() => Promise.reject(failure)) });

    await expect(openImapMailbox(config)).rejects.toBe(failure);
    expect(server.close).toHaveBeenCalled();
  });

  it('lists the oldest mails first, up to the limit, with their sizes', async () => {
    const server = fakeServer();
    const mailbox = await openImapMailbox(config);

    await expect(mailbox.list(3)).resolves.toEqual([
      { id: '1', size: 100 },
      { id: '3', size: 100 },
      { id: '5', size: 100 },
    ]);
    expect(server.fetchAll).toHaveBeenCalledWith('1,3,5', { uid: true, size: true }, { uid: true });
  });

  it('lists nothing in an empty inbox, without fetching', async () => {
    const server = fakeServer({ search: vi.fn(() => Promise.resolve([])) });
    const mailbox = await openImapMailbox(config);

    await expect(mailbox.list(20)).resolves.toEqual([]);
    expect(server.fetchAll).not.toHaveBeenCalled();
  });

  it('reads a mail up to one byte past the limit, and no mail it knows is too big', async () => {
    const server = fakeServer();
    const mailbox = await openImapMailbox(config);

    await expect(mailbox.read({ id: '3', size: 4 }, 10)).resolves.toEqual(Buffer.from('mail'));
    expect(server.fetchOne).toHaveBeenCalledWith(
      '3',
      { uid: true, source: { maxLength: 11 } },
      { uid: true },
    );
    server.fetchOne.mockClear();
    await expect(mailbox.read({ id: '3', size: 11 }, 10)).resolves.toBe('tooBig');
    expect(server.fetchOne).not.toHaveBeenCalled();
  });

  it('calls a mail too big when more than the limit came, and gone when nothing did', async () => {
    const server = fakeServer();
    const mailbox = await openImapMailbox(config);

    server.fetchOne.mockResolvedValueOnce({ uid: 3, source: Buffer.alloc(11) });
    await expect(mailbox.read({ id: '3', size: null }, 10)).resolves.toBe('tooBig');
    server.fetchOne.mockResolvedValueOnce(false as never);
    await expect(mailbox.read({ id: '3', size: null }, 10)).resolves.toBeNull();
  });

  it('moves a mail to the folder as the server named it, and fails when it didn’t move', async () => {
    const server = fakeServer();
    const mailbox = await openImapMailbox(config);

    await mailbox.moveToProcessed({ id: '3', size: 100 });
    expect(server.messageMove).toHaveBeenCalledWith('3', 'INBOX.Processed', { uid: true });

    server.messageMove.mockResolvedValueOnce(false as never);
    await expect(mailbox.moveToProcessed({ id: '3', size: 100 })).rejects.toMatchObject({
      code: FOLDER_REFUSED_CODE,
    });
  });

  it('logs out and closes, and never throws while closing', async () => {
    const server = fakeServer({ logout: vi.fn(() => Promise.reject(new Error('gone'))) });
    const mailbox = await openImapMailbox(config);

    await expect(mailbox.close()).resolves.toBeUndefined();
    expect(server.logout).toHaveBeenCalled();
    expect(server.close).toHaveBeenCalled();
  });
});
