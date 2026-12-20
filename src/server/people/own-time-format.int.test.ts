/**
 * @file Integration tests for the user's own time format: saving a clock,
 * going back to the default, and what the account's row reads.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { writeSettings } from '@/server/settings';

import {
  actorFor,
  createUser,
  savedTimeFormat,
  setupTestContext,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import setOwnTimeFormat, { ownTimeFormat } from './own-time-format';

const { ctx, db } = setupTestContext();

let jane: Actor;

beforeEach(async () => {
  jane = await actorFor(db, await createUser(db, 'jane@adiutor.test'));
});

describe('setOwnTimeFormat', () => {
  it('saves the clock with the account, and nobody else’s', async () => {
    const sam = await createUser(db, 'sam@adiutor.test');

    expect(await setOwnTimeFormat(ctx, jane, '12h')).toBe('12h');

    expect(await savedTimeFormat(db, jane.id)).toBe('12h');
    expect(await savedTimeFormat(db, sam)).toBeNull();
  });

  it('goes back to the default', async () => {
    await setOwnTimeFormat(ctx, jane, '12h');

    expect(await setOwnTimeFormat(ctx, jane, 'default')).toBeNull();

    expect(await savedTimeFormat(db, jane.id)).toBeNull();
  });

  it.each(['auto', '', null, 'h12'])('refuses %j, and keeps what was saved', async (choice) => {
    await setOwnTimeFormat(ctx, jane, '24h');

    await expect(setOwnTimeFormat(ctx, jane, choice)).rejects.toThrow('validation.timeFormat');

    expect(await savedTimeFormat(db, jane.id)).toBe('24h');
  });
});

describe('ownTimeFormat', () => {
  it('gives the default until they choose, also after it changes', async () => {
    expect(await ownTimeFormat(ctx, jane)).toEqual({ chosen: null, defaultTimeFormat: '24h' });

    await db.transaction((tx) => writeSettings(tx, { 'staff.default_time_format': 'auto' }));
    expect(await ownTimeFormat(ctx, jane)).toEqual({ chosen: null, defaultTimeFormat: 'auto' });

    await setOwnTimeFormat(ctx, jane, '12h');
    expect(await ownTimeFormat(ctx, jane)).toEqual({ chosen: '12h', defaultTimeFormat: 'auto' });
  });
});
