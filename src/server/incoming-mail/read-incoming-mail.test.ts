/**
 * @file Tests that a failure of the mailbox for replies is named by its kind
 * only, never with the server's reply (which can hold the mailbox's user
 * name), that the mailbox is closed whatever happens, that a run keeps to its
 * deadline, that a mail is downloaded whole only when its start names a
 * reply address, and that a mail tried too often is moved unread.
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { MAIL_HEAD_BYTES, MAIL_MAX_BYTES, MAX_MAIL_ATTEMPTS } from '@/lib/incoming-mail';

import type { ServiceContext } from '../context';
import { IMAP_STEP_TIMEOUT_MS } from './imap-mailbox';
import { forgetAttempts, noteAttempt } from './mail-attempts';
import { type Mailbox, openActiveMailbox } from './mailbox';
import readIncomingMail, { MOVE_MIN_MS } from './read-incoming-mail';
import takeMail, { needsWholeMail } from './take-mail';

vi.mock('@/lib/env', () => ({ env: {} }));
vi.mock('./mailbox', () => ({ openActiveMailbox: vi.fn() }));
vi.mock('./take-mail', () => ({ default: vi.fn(), needsWholeMail: vi.fn() }));
vi.mock('./mail-attempts', () => ({
  mailKeyOf: vi.fn(({ key }: { key: string }) => `hash of ${key}`),
  noteAttempt: vi.fn(),
  forgetAttempts: vi.fn(),
}));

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
    list: vi.fn(() => Promise.resolve([{ id: '1', key: 'mail 1', size: 10 }])),
    read: vi.fn(() => Promise.resolve({ source: Buffer.from('mail'), complete: true })),
    moveToProcessed: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(takeMail).mockReset().mockResolvedValue('added');
  vi.mocked(needsWholeMail).mockReset().mockResolvedValue(true);
  vi.mocked(noteAttempt).mockReset().mockResolvedValue(1);
  vi.mocked(forgetAttempts).mockReset().mockResolvedValue();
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
    // The try still counts, so the mail is moved unread once it has failed too often.
    expect(noteAttempt).toHaveBeenCalledWith(ctx.db, 'hash of mail 1');
    expect(forgetAttempts).not.toHaveBeenCalled();
  });

  it('counts a try before reading a mail, and forgets it once the mail is moved', async () => {
    const mailbox = fakeMailbox();
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });

    await readIncomingMail(ctx, later);

    const [noted] = vi.mocked(noteAttempt).mock.invocationCallOrder;
    const [read] = vi.mocked(mailbox.read).mock.invocationCallOrder;
    const [moved] = vi.mocked(mailbox.moveToProcessed).mock.invocationCallOrder;
    const [forgotten] = vi.mocked(forgetAttempts).mock.invocationCallOrder;
    expect(noted).toBeLessThan(read ?? 0);
    expect(moved).toBeLessThan(forgotten ?? 0);
    expect(forgetAttempts).toHaveBeenCalledWith(ctx.db, 'hash of mail 1');
  });

  it('moves a mail tried too often unread, so the mails behind it are read', async () => {
    const mailbox = fakeMailbox({
      list: vi.fn(() =>
        Promise.resolve([
          { id: '1', key: 'mail 1', size: 10 },
          { id: '2', key: 'mail 2', size: 10 },
        ]),
      ),
    });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    vi.mocked(noteAttempt).mockResolvedValueOnce(MAX_MAIL_ATTEMPTS + 1);

    await expect(readIncomingMail(ctx, later)).resolves.toEqual({
      added: 1,
      refused: 0,
      held: 0,
      ignored: 0,
      unreadable: 1,
    });
    expect(mailbox.read).toHaveBeenCalledTimes(1);
    expect(mailbox.read).toHaveBeenCalledWith(
      expect.objectContaining({ id: '2' }),
      MAIL_HEAD_BYTES,
    );
    expect(mailbox.moveToProcessed).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
    expect(mailbox.moveToProcessed).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
    expect(forgetAttempts).toHaveBeenCalledWith(ctx.db, 'hash of mail 1');
  });

  it('sets aside a mail whose start names no working reply address, without downloading it', async () => {
    const head = { source: Buffer.from('From: someone\r\n\r\nHello'), complete: false };
    const mailbox = fakeMailbox({ read: vi.fn(() => Promise.resolve(head)) });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });
    vi.mocked(needsWholeMail).mockResolvedValueOnce(false);

    await expect(readIncomingMail(ctx, later)).resolves.toEqual({
      added: 0,
      refused: 0,
      held: 0,
      ignored: 1,
      unreadable: 0,
    });
    expect(mailbox.read).toHaveBeenCalledTimes(1);
    expect(mailbox.read).toHaveBeenCalledWith(
      expect.objectContaining({ id: '1' }),
      MAIL_HEAD_BYTES,
    );
    expect(needsWholeMail).toHaveBeenCalledWith(ctx, head, 'support@adiutor.test');
    expect(takeMail).not.toHaveBeenCalled();
    expect(mailbox.moveToProcessed).toHaveBeenCalled();
  });

  it('downloads a mail whole once its start names a reply address, and takes that', async () => {
    const whole = { source: Buffer.from('the whole mail'), complete: true };
    const mailbox = fakeMailbox({
      read: vi
        .fn()
        .mockResolvedValueOnce({ source: Buffer.from('To: someone\n\nits start'), complete: false })
        .mockResolvedValueOnce(whole),
    });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });

    await readIncomingMail(ctx, later);

    expect(mailbox.read).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: '1' }),
      MAIL_MAX_BYTES,
    );
    expect(takeMail).toHaveBeenCalledWith(ctx, whole, 'support@adiutor.test');
  });

  it('downloads a mail whole when its headers run past its start, which can’t say whose it is', async () => {
    const whole = { source: Buffer.from('the whole mail'), complete: true };
    const mailbox = fakeMailbox({
      read: vi
        .fn()
        .mockResolvedValueOnce({ source: Buffer.from('Received: by a long way'), complete: false })
        .mockResolvedValueOnce(whole),
    });
    vi.mocked(openActiveMailbox).mockResolvedValueOnce({
      mailbox,
      replyAddress: 'support@adiutor.test',
    });

    await readIncomingMail(ctx, later);

    expect(needsWholeMail).not.toHaveBeenCalled();
    expect(mailbox.read).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: '1' }),
      MAIL_MAX_BYTES,
    );
    expect(takeMail).toHaveBeenCalledWith(ctx, whole, 'support@adiutor.test');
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
      held: 0,
      ignored: 0,
      unreadable: 0,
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
          { id: '1', key: 'mail 1', size: 10 },
          { id: '2', key: 'mail 2', size: 10 },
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
      held: 0,
      ignored: 0,
      unreadable: 0,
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
      held: 0,
      ignored: 0,
      unreadable: 0,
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
      held: 0,
      ignored: 0,
      unreadable: 0,
    });
    expect(takeMail).not.toHaveBeenCalled();
    expect(mailbox.moveToProcessed).not.toHaveBeenCalled();
    expect(forgetAttempts).toHaveBeenCalledWith(ctx.db, 'hash of mail 1');
  });
});
