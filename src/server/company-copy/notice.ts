/**
 * @file The email that tells whoever asked for a copy of a company's data
 * that it's ready, or that it couldn't be made (decision 0102). It links to
 * the company's Data tab, never to the file, which needs a sign-in and a
 * confirmation. It's read when it's sent.
 */
import { and, eq } from 'drizzle-orm';

import { company, companyCopy, membership, user } from '@/db/schema';
import { companyCopyFinishedEmail } from '@/emails/company-copy-finished';
import { getPermissions } from '@/lib/authz/permissions';
import type { Email } from '@/lib/email';

import { loadEmailBrand } from '../branding';
import type { ServiceContext } from '../context';
import recipientLocale from '../recipient-locale';
import recipientTimeFormat from '../recipient-time-format';
import recipientTimeZone from '../recipient-time-zone';
import { copyPermission } from './copies';

/**
 * Reads the email about a finished copy.
 *
 * @param ctx - Service context (the database and the app's address).
 * @param copyId - The copy.
 * @returns The email, or `null` when the copy is gone or whoever asked may no longer have it.
 */
export default async function companyCopyEmailFor(
  ctx: Pick<ServiceContext, 'db' | 'baseUrl'>,
  copyId: string,
): Promise<Email | null> {
  const [found] = await ctx.db
    .select({ copy: companyCopy, company, person: user, role: membership.role })
    .from(companyCopy)
    .innerJoin(company, eq(company.id, companyCopy.companyId))
    .innerJoin(user, eq(user.id, companyCopy.requestedBy))
    .leftJoin(membership, and(eq(membership.userId, user.id), eq(membership.companyId, company.id)))
    .where(eq(companyCopy.id, copyId));
  if (!found || found.copy.endsAt === null || found.person.deactivatedAt !== null) {
    return null;
  }
  const { copy, person } = found;
  const permissions = getPermissions({
    platformRole: person.platformRole ?? null,
    companyRole: found.role,
    company: { deactivated: found.company.deactivatedAt !== null },
  });
  if (!permissions.has(copyPermission(copy.kind))) {
    return null;
  }
  return companyCopyFinishedEmail(person.email, {
    appUrl: ctx.baseUrl,
    locale: await recipientLocale(ctx, person.locale),
    timeZone: await recipientTimeZone(ctx, person.timeZone),
    timeFormat: await recipientTimeFormat(ctx, person.timeFormat),
    company: found.company.name,
    ready: copy.state === 'ready',
    forStaff: copy.kind === 'staff',
    endsAt: found.copy.endsAt,
    url: `${ctx.baseUrl}/companies/${found.company.slug}/data`,
    brand: await loadEmailBrand(ctx.db),
  });
}
