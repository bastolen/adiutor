/**
 * @file Reads the email that tells another staff Admin that a project's
 * deletion was planned (decision 0100), when it's sent: a deletion that was
 * cancelled or has started meanwhile sends nothing. The emails are queued by
 * `tellStaffAdminsOfPlannedDeletion` (`src/server/planned-deletion-notice.ts`).
 */
import { and, eq, isNull } from 'drizzle-orm';

import { plannedDeletion, project, user } from '@/db/schema';
import { deletionPlannedEmail } from '@/emails/deletion-planned';
import { PLATFORM_ADMIN_ROLE } from '@/lib/authz/roles';
import displayName from '@/lib/display-name';
import type { Email } from '@/lib/email';

import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import type { DeletionPlannedPayload } from '../queue';
import recipientLocale from '../recipient-locale';
import recipientTimeFormat from '../recipient-time-format';
import recipientTimeZone from '../recipient-time-zone';

/**
 * One staff Admin's email about the planned deletion, read now: the project,
 * who planned it by name, and when it's due, in the recipient's own language
 * and time zone.
 *
 * @param ctx - Service context (the database and the app's address).
 * @param payload - Who to tell, and which planned deletion.
 * @returns The email, or `null` when the recipient is no longer an active staff Admin, or the
 *   deletion was cancelled or has started.
 */
export async function deletionPlannedEmailFor(
  ctx: Pick<ServiceContext, 'db' | 'baseUrl'>,
  payload: DeletionPlannedPayload,
): Promise<Email | null> {
  const [recipient] = await ctx.db
    .select()
    .from(user)
    .where(
      and(
        eq(user.id, payload.recipientId),
        eq(user.platformRole, PLATFORM_ADMIN_ROLE),
        isNull(user.deactivatedAt),
      ),
    );
  const [planned] = await ctx.db
    .select({
      key: project.key,
      name: project.name,
      dueAt: plannedDeletion.dueAt,
      byName: user.name,
      byEmail: user.email,
    })
    .from(plannedDeletion)
    .innerJoin(project, eq(project.id, plannedDeletion.projectId))
    .leftJoin(user, eq(user.id, plannedDeletion.plannedBy))
    .where(and(eq(plannedDeletion.id, payload.deletionId), isNull(project.deletionStartedAt)));
  if (!recipient || !planned) {
    return null;
  }
  const { key, name, dueAt, byName, byEmail } = planned;
  return deletionPlannedEmail(recipient.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, recipient.locale),
    timeZone: await recipientTimeZone(ctx, recipient.timeZone),
    timeFormat: await recipientTimeFormat(ctx, recipient.timeFormat),
    target: { kind: 'project', key, name },
    dueAt,
    byName: byEmail === null ? null : displayName({ name: byName ?? '', email: byEmail }),
    url: `${ctx.baseUrl}/projects/${key}/settings`,
    brand: await loadEmailBrand(ctx.db),
  });
}
