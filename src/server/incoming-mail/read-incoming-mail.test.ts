/**
 * @file Tests that a failure of the mailbox for replies is named by its kind
 * only, never with the server's reply (which can hold the mailbox's user
 * name), that the mailbox is closed whatever happens, and that a run keeps to
 * its deadline.
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { ServiceContext } from '../context';
import { IMAP_STEP_TIMEOUT_MS } from './imap-mailbox';
import { type Mailbox, openActiveMailbox } from './mailbox';
import readIncomingMail, { MOVE_MIN_MS } from './read-incoming-mail';
import takeMail from './take-mail';

vi.mock('@/lib/env', () => ({ env: {} }));
vi.mock('./mailbox', () => ({ openActiveMailbox: vi.fn() }));
vi.mock('./take-mail', () => ({ default: vi.fn() }));

/** A service context the mocks never look into. */
const ctx = { db: {} } as unknown as ServiceContext;

/** Far enough ahead to read every mail. */
const later = new Date(Date.now() + 60_000);

/**
 * A fake mailbox with one mail waiting.
 *
 * @param overrides - What some of its calls do instead.
 * @returns The mailbox.
 */
function fakeMailbox(overrides: Partial<Mailbox> = {}): Mailbox {
  return {
    list: vi.fn(() => Promise.resolve([{ id: '1', size: 10 }])),
    read: vi.fn(() => Promise.resolve({ source: Buffer.from('mail'), complete: true })),
    moveToProcessed: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(takeMail).mockReset().mockResolvedValue('added');
});

describe('readIncomingMail', () => {
  it('names a login the server refused by its kind, without the server’s reply', async () => {
    vi.mocked(openActiveMailbox).mockRejectedValueOnce(
      Object.assign(new Error('NO [AUTHENTICATIONFAILED] replies@adiutor.test'), {
        authenticationFailed: true,
      }),
    );

    const error = await readIncomingMail(ctx, later).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Incoming mail couldn't be read (loginRefused)");
  });

  it('names a mailbox that failed midway as unreachable, and closes it', async () => {
    const mailbox = fakeMailbox({
      moveToProcessed: vi.fn(() => Promise.reject(new Error('BAD replies@adiutor.test'))),
    });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });

    await expect(readIncomingMail(ctx, later)).rejects.toThrow(
      "Incoming mail couldn't be read (unreachable)",
    );
    expect(mailbox.close).toHaveBeenCalled();
  });

  it('leaves a mail it couldn’t take in the mailbox, and fails with the fault', async () => {
    const mailbox = fakeMailbox();
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    const fault = new Error('the database is down');
    vi.mocked(takeMail).mockRejectedValueOnce(fault);

    await expect(readIncomingMail(ctx, later)).rejects.toBe(fault);
    expect(mailbox.moveToProcessed).not.toHaveBeenCalled();
    expect(mailbox.close).toHaveBeenCalled();
  });

  it('gives the mailbox one step’s time past the deadline, and lists nothing once it’s past', async () => {
    const mailbox = fakeMailbox();
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    const past = new Date(Date.now() - 1);

    await expect(readIncomingMail(ctx, past)).resolves.toEqual({
      added: 0,
      refused: 0,
      ignored: 0,
    });
    expect(vi.mocked(openActiveMailbox).mock.lastCall?.[2]).toEqual(
      new Date(past.getTime() + IMAP_STEP_TIMEOUT_MS),
    );
    expect(mailbox.list).not.toHaveBeenCalled();
    expect(mailbox.close).toHaveBeenCalled();
  });

  it('starts no mail past the deadline', async () => {
    const deadline = new Date(Date.now() + 60_000);
    const mailbox = fakeMailbox({
      list: vi.fn(() =>
        Promise.resolve([
          { id: '1', size: 10 },
          { id: '2', size: 10 },
        ]),
      ),
    });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    // Taking the first mail takes the run past its deadline.
    vi.mocked(takeMail).mockImplementationOnce(() => {
      deadline.setTime(Date.now() - 1);
      return Promise.resolve('added');
    });

    await expect(readIncomingMail(ctx, deadline)).resolves.toEqual({
      added: 1,
      refused: 0,
      ignored: 0,
    });
    expect(mailbox.read).toHaveBeenCalledTimes(1);
    expect(mailbox.moveToProcessed).toHaveBeenCalledTimes(1);
  });

  it('leaves the move to the next run when too little time is left for it', async () => {
    const deadline = new Date(Date.now() + 60_000);
    const mailbox = fakeMailbox();
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    // Taking the mail leaves less than a move's time before the mailbox must be done with.
    vi.mocked(takeMail).mockImplementationOnce(() => {
      const now = vi
        .spyOn(Date, 'now')
        .mockReturnValue(deadline.getTime() + IMAP_STEP_TIMEOUT_MS - MOVE_MIN_MS + 1);
      onTestFinished(() => {
        now.mockRestore();
      });
      return Promise.resolve('added');
    });

    await expect(readIncomingMail(ctx, deadline)).resolves.toEqual({
      added: 1,
      refused: 0,
      ignored: 0,
    });
    expect(mailbox.moveToProcessed).not.toHaveBeenCalled();
    expect(mailbox.close).toHaveBeenCalled();
  });

  it('skips a mail that’s gone, without moving it', async () => {
    const mailbox = fakeMailbox({ read: vi.fn(() => Promise.resolve(null)) });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });

    await expect(readIncomingMail(ctx, later)).resolves.toEqual({
      added: 0,
      refused: 0,
      ignored: 0,
    });
    expect(takeMail).not.toHaveBeenCalled();
    expect(mailbox.moveToProcessed).not.toHaveBeenCalled();
  });
});
