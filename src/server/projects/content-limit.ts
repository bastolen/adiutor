/**
 * @file How often one person changes what a project holds (decision 0088):
 * its milestones and labels, which are never deleted, so every add leaves a
 * row for good and every change an audit event. Shared by `milestones.ts`
 * and `labels.ts`, which take it once a change has passed its checks and
 * before its transaction starts, as every limit but a link claim's is.
 */
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { actingUserId } from '../signed-in-as';

/**
 * Counts a change to a project's milestones or labels (adding, changing,
 * closing, reopening, archiving, restoring) against the person making it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @throws {ServiceError} `rate_limited` past `RATE_LIMITS.projectContentChangesPerUser`.
 */
export default async function assertProjectContentChangeLimit(
  ctx: Pick<ServiceContext, 'db'>,
  actor: Actor,
): Promise<void> {
  await assertRateLimit(
    ctx,
    `project-content-change:user:${actingUserId(actor)}`,
    RATE_LIMITS.projectContentChangesPerUser,
  );
}
