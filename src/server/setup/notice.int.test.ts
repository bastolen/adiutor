/**
 * @file Integration tests for dismissing the dashboard's "Finish setting up",
 * saved with the account.
 */
import { describe, expect, it } from 'vitest';

import { setupTestContext, staffActor } from '../../../tests/integration/helpers';
import { dismissSetupNotice, isSetupNoticeDismissed } from './notice';

const { ctx, db } = setupTestContext();

describe('dismissSetupNotice', () => {
  it('hides the notice for the Admin who dismissed it, and only for them', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');

    await expect(isSetupNoticeDismissed(ctx, jane)).resolves.toBe(false);
    await dismissSetupNotice(ctx, jane);
    await dismissSetupNotice(ctx, jane);

    await expect(isSetupNoticeDismissed(ctx, jane)).resolves.toBe(true);
    await expect(isSetupNoticeDismissed(ctx, sam)).resolves.toBe(false);
  });
});
