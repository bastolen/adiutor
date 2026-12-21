/**
 * @file Integration tests for the setup's server check: every state each
 * part can be in, and that it only reads.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { setting } from '@/db/schema';

import {
  fromIp,
  saveSettings,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { storageFor } from '../storage';
import { TICK_LATE_MINUTES } from '../tick-record';
import { FIRST_TICK_MINUTES, readServerChecks } from './checks';
import type { SetupEnvironment } from './step-contents';

const { ctx, db, sent } = setupTestContext();

/** A server whose environment sets nothing, whatever the machine running the tests has. */
const NOTHING: SetupEnvironment = {};

/** The staff Admin who looks. */
let admin: Actor;

/** A folder of the test's own, for files. */
let folder: string;

/**
 * A moment some minutes ago.
 *
 * @param minutes - How many.
 * @returns The moment.
 */
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

beforeEach(async () => {
  admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
  folder = await mkdtemp(path.join(tmpdir(), 'adiutor-checks-'));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

describe('the address', () => {
  it.each([
    ['https://support.adiutor.test', 'secure'],
    ['http://localhost:3000', 'local'],
    ['http://support.adiutor.test', 'insecure'],
  ])('%s is %s', async (baseUrl, state) => {
    const { address } = await readServerChecks({ ...ctx, baseUrl }, admin, NOTHING);
    expect(address).toEqual({ state, origin: baseUrl });
  });
});

describe('the background jobs', () => {
  it.each([
    ['fine', 1, 60],
    ['late', TICK_LATE_MINUTES + 1, 60],
  ] as const)('are %s by the last tick', async (state, tick, setUp) => {
    const lastTickAt = minutesAgo(tick);
    await saveSettings(db, {
      'jobs.last_tick': lastTickAt,
      'setup.completed_at': minutesAgo(setUp),
    });
    expect((await readServerChecks(ctx, admin, NOTHING)).jobs).toEqual({ state, lastTickAt });
  });

  it.each([
    ['waiting', FIRST_TICK_MINUTES - 1],
    ['never', FIRST_TICK_MINUTES + 1],
  ])('are %s without a tick, by how long ago the account was made', async (state, minutes) => {
    await saveSettings(db, { 'setup.completed_at': minutesAgo(minutes) });
    expect((await readServerChecks(ctx, admin, NOTHING)).jobs).toEqual({ state, lastTickAt: null });
  });
});

describe('the IP address', () => {
  it.each([
    ['203.0.113.7', { state: 'address', address: '203.0.113.7' }],
    ['2001:0db8:0001:0002:0000:0000:0000:0000', { state: 'network', address: '2001:db8:1:2::' }],
    ['172.18.0.1', { state: 'private', address: '172.18.0.1' }],
    ['127.0.0.1', { state: 'private', address: '127.0.0.1' }],
  ])('%s, as the server sees it', async (ip, expected) => {
    expect((await readServerChecks(fromIp(ctx, ip), admin, NOTHING)).ip).toEqual(expected);
  });

  it('needs attention when none could be read', async () => {
    expect((await readServerChecks(ctx, admin, NOTHING)).ip.state).toBe('unknown');
  });

  it('has nothing to compare on this computer, unless it is an address from outside', async () => {
    const local = { ...ctx, baseUrl: 'http://localhost:3000' };
    /**
     * The state for an address.
     *
     * @param ip - The address.
     * @returns The state.
     */
    const stateOf = async (ip: string) =>
      (await readServerChecks(fromIp(local, ip), admin, NOTHING)).ip.state;
    expect((await readServerChecks(local, admin, NOTHING)).ip.state).toBe('local');
    expect(await stateOf('172.18.0.1')).toBe('local');
    expect(await stateOf('203.0.113.7')).toBe('address');
  });
});

describe('the mail server', () => {
  it('is missing until one is set', async () => {
    expect((await readServerChecks(ctx, admin, NOTHING)).mail.state).toBe('missing');
  });

  it('is named with the sender, never with its password', async () => {
    const checks = await readServerChecks(ctx, admin, {
      SMTP_URL: 'smtps://mailer:env-secret@smtp.adiutor.test:465',
      EMAIL_FROM: 'Adiutor <mail@adiutor.test>',
    });
    expect(checks.mail).toEqual({
      state: 'fine',
      host: 'smtp.adiutor.test',
      from: 'Adiutor <mail@adiutor.test>',
    });
    expect(JSON.stringify(checks)).not.toContain('env-secret');
  });

  it('needs attention when the environment names one that cannot be read', async () => {
    const checks = await readServerChecks(ctx, admin, { SMTP_URL: 'not a url' });
    expect(checks.mail.state).toBe('unreadable');
  });
});

describe('the file storage', () => {
  /**
   * How the storage is with a folder chosen in Settings.
   *
   * @param enabled - Whether attaching files is on.
   * @returns The state.
   */
  async function withFolder(enabled = true): Promise<string> {
    await saveSettings(db, {
      'attachments.storage': { driver: 'local', dir: folder },
      'attachments.enabled': enabled,
    });
    return (await readServerChecks(ctx, admin, NOTHING)).storage.state;
  }

  it('is missing until one is chosen, and off when the environment says so', async () => {
    expect((await readServerChecks(ctx, admin, NOTHING)).storage).toEqual({
      state: 'missing',
      view: null,
    });
    const off = await readServerChecks(ctx, admin, { ATTACHMENTS_STORAGE: 'off' });
    expect(off.storage.state).toBe('off');
  });

  it('needs setting up as Adiutor’s, then is fine, also with attaching files off', async () => {
    expect(await withFolder()).toBe('notSetUp');
    await storageFor({ driver: 'local', dir: folder }).setUp();
    expect(await withFolder()).toBe('fine');
    expect(await withFolder(false)).toBe('fineButOff');
  });
});

it('changes nothing and sends nothing', async () => {
  await saveSettings(db, { 'setup.guide': { steps: { basics: 'done' }, finishedAt: null } });
  const before = await db.select().from(setting).orderBy(setting.key);
  await readServerChecks(ctx, admin, NOTHING);
  expect(await db.select().from(setting).orderBy(setting.key)).toEqual(before);
  expect(sent).toEqual([]);
});
