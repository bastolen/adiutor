/**
 * @file Integration tests for the user's own choices about emails about
 * requests: all of them, on by default, and, for the staff who work on
 * requests, new ones, off by default; each saved for themselves only. That
 * they're refused while a staff member is signed in as them is in the
 * authorization matrix.
 */
import { describe, expect, it } from 'vitest';

import {
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import {
  ownNewRequestEmails,
  ownRequestEmails,
  setOwnNewRequestEmails,
  setOwnRequestEmails,
} from './request-emails';

const { ctx, db } = setupTestContext();

describe('emails about requests, in the user’s own account', () => {
  it('are on until the user turns them off, and on again when they turn them on', async () => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const colleague = await memberActor(db, company.id, 'client');

    expect(await ownRequestEmails(ctx, client)).toBe(true);
    expect(await setOwnRequestEmails(ctx, client, false)).toBe(false);
    expect(await ownRequestEmails(ctx, client)).toBe(false);
    // Only their own.
    expect(await ownRequestEmails(ctx, colleague)).toBe(true);

    await setOwnRequestEmails(ctx, client, true);
    expect(await ownRequestEmails(ctx, client)).toBe(true);
  });
});

describe('emails about new requests, in a staff member’s own account', () => {
  it('are off until a staff member who works on requests turns them on, for themselves only', async () => {
    const support = await staffActor(db, 'support');
    const manager = await staffActor(db, 'manager');

    expect(await ownNewRequestEmails(ctx, support)).toBe(false);
    expect(await setOwnNewRequestEmails(ctx, support, true)).toBe(true);
    expect(await ownNewRequestEmails(ctx, support)).toBe(true);
    expect(await ownNewRequestEmails(ctx, manager)).toBe(false);

    await setOwnNewRequestEmails(ctx, support, false);
    expect(await ownNewRequestEmails(ctx, support)).toBe(false);
  });

  it('aren’t a choice for Finance or anyone at a company', async () => {
    const company = await createCompany(db);
    const admin = await memberActor(db, company.id, 'admin');
    const finance = await staffActor(db, 'finance');

    expect(await ownNewRequestEmails(ctx, admin)).toBeNull();
    expect(await ownNewRequestEmails(ctx, finance)).toBeNull();
    await expect(setOwnNewRequestEmails(ctx, admin, true)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(setOwnNewRequestEmails(ctx, finance, true)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
