/**
 * @file Integration tests for the user's own choice about emails about
 * tasks: on by default, saved for themselves only, shown only to someone who
 * sees a project while projects are on, and refused while a staff member is
 * signed in as them.
 */
import { describe, expect, it } from 'vitest';

import {
  saveSettings,
  setupTestContext,
  signedInAs,
  staffActor,
  staffMemberOf,
  storeProject,
} from '../../../tests/integration/helpers';
import { ownTaskEmails, setOwnTaskEmails } from './task-emails';

const { ctx, db } = setupTestContext();

describe('emails about tasks, in the user’s own account', () => {
  it('are on until the user turns them off, and on again when they turn them on', async () => {
    await saveSettings(db, { 'projects.enabled': true });
    const project = await storeProject(db);
    const member = await staffMemberOf(db, project.id, 'support');
    const colleague = await staffMemberOf(db, project.id, 'support');

    expect(await ownTaskEmails(ctx, member)).toBe(true);
    expect(await setOwnTaskEmails(ctx, member, false)).toBe(false);
    expect(await ownTaskEmails(ctx, member)).toBe(false);
    // Only their own.
    expect(await ownTaskEmails(ctx, colleague)).toBe(true);

    await setOwnTaskEmails(ctx, member, true);
    expect(await ownTaskEmails(ctx, member)).toBe(true);
  });

  it('are no choice while projects are off, or for someone who sees no project', async () => {
    const project = await storeProject(db);
    const member = await staffMemberOf(db, project.id, 'support');
    expect(await ownTaskEmails(ctx, member)).toBeNull();

    await saveSettings(db, { 'projects.enabled': true });
    expect(await ownTaskEmails(ctx, await staffActor(db, 'support'))).toBeNull();
    expect(await ownTaskEmails(ctx, member)).toBe(true);
  });

  it('are refused while a staff member is signed in as the user', async () => {
    const project = await storeProject(db);
    const member = await staffMemberOf(db, project.id, 'support');
    const staff = await staffActor(db, 'platform_admin');

    await expect(setOwnTaskEmails(ctx, signedInAs(member, staff), false)).rejects.toMatchObject({
      code: 'signed_in_as',
    });
  });
});
