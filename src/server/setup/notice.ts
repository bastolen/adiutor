/**
 * @file Whether a staff Admin dismissed the dashboard's "Finish setting up"
 * (decision 0097). It's saved with the account, so the dashboard knows on the
 * server and it stays dismissed on every device. Each Admin dismisses only
 * their own: another one still sees it until the setup is finished. Not a
 * security change: no audit event or notice.
 */
import { eq } from 'drizzle-orm';

import { user } from '@/db/schema';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';

/**
 * Records that the actor dismissed the notice; dismissing again keeps it
 * dismissed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, as only they see the notice.
 */
export async function dismissSetupNotice(ctx: ServiceContext, actor: Actor): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  await ctx.db
    .update(user)
    .set({ setupNoticeDismissedAt: new Date() })
    .where(eq(user.id, actor.id));
}

/**
 * Whether the actor dismissed the notice.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Whether they did.
 */
export async function isSetupNoticeDismissed(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const [row] = await ctx.db
    .select({ dismissedAt: user.setupNoticeDismissedAt })
    .from(user)
    .where(eq(user.id, actor.id));
  return Boolean(row?.dismissedAt);
}
