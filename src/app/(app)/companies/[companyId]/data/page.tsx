/**
 * @file A company's Data tab, served at `/companies/[companyId]/data`
 * (decision 0102): making a copy of the company's data and downloading the
 * copies of the last 7 days, for the company's Admins and the staff Admins
 * (`company:copy`); everyone else gets the 404 page. The staff Admins
 * (`company:copy-staff`, decision 0103) choose whether a copy is for the
 * company or for the staff, and only they see the staff's copies, marked with
 * a badge. Making and downloading both ask for a confirmation with a second step first, and neither works
 * while signed in as someone.
 */
import { Archive } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import DownloadLink from '@/components/ui/download-link';
import EmptyState from '@/components/ui/empty-state';
import RowAction from '@/components/ui/row-action';
import { PageSkeleton } from '@/components/ui/skeleton';
import { readableWidth } from '@/components/ui/styles';
import cn from '@/lib/cn';
import { COMPANY_COPY_DAYS, COMPANY_COPY_KINDS, companyCopyPath } from '@/lib/company-copy';
import { formatFileSize } from '@/lib/format';
import ClientMessages from '@/lib/i18n/client-messages';
import getReaderTimes from '@/lib/i18n/request-times';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { listCompanyCopies } from '@/server/company-copy';
import { companyPermissionMetadata } from '@/server/page-metadata';

import makeCopyAction from './actions';
import MakeCopyDialog from './make-copy-dialog';
import { DOWNLOAD_REFUSALS, REFUSED_PARAM } from './refusals';
import RefusedAlert from './refused-alert';

/**
 * Page metadata: "Data" in the company's title template for those who may
 * copy its data, and the 404 page's title for everyone else.
 */
// i18n-check t('companies.data.title')
export const generateMetadata = companyPermissionMetadata('company:copy', 'companies.data.title');

/**
 * Loads and shows the company's copies.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the company's ID or URL name.
 * @param props.searchParams - Query parameters: `refused` after a download that was refused.
 */
async function CompanyData({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId }, query] = await Promise.all([params, searchParams]);
  const { actor, company, permissions } = await requireCompanyAccess(companyId, 'company:copy');
  const mayChooseKind = permissions.has('company:copy-staff');
  const [copies, t, locale, times] = await Promise.all([
    listCompanyCopies(appContext, actor, { company: company.id }),
    getTranslations('companies.data'),
    getLocale(),
    getReaderTimes(),
  ]);
  const asked = searchParam(query[REFUSED_PARAM]);
  const refused = DOWNLOAD_REFUSALS.find((reason) => reason === asked);
  const beingMade = copies.filter(({ state }) => state === 'making');
  const makingKinds = COMPANY_COPY_KINDS.filter((kind) =>
    beingMade.some((copy) => copy.kind === kind),
  );
  // Off only when every kind the reader may make is being made.
  const allMaking = mayChooseKind
    ? makingKinds.length === COMPANY_COPY_KINDS.length
    : makingKinds.length > 0;
  const makingHints = allMaking
    ? beingMade.map((copy) => `company-copy-making-${copy.id}`).join(' ')
    : undefined;
  const signedInAs = actor.signedInAs !== null;

  return (
    <RecentConfirmationProvider
      required={actor.canConfirmSessions}
      returnTo={`/companies/${encodeURIComponent(company.slug)}/data`}
      {...confirmationWindow(actor.mfaConfirmedUntil)}
    >
      <Card
        id="company-copies"
        title={t('cardTitle', { company: company.name })}
        description={t('cardDescription', { days: COMPANY_COPY_DAYS })}
        actions={
          mayChooseKind ? (
            <ClientMessages namespaces={['companies.data']}>
              <MakeCopyDialog
                company={{ slug: company.slug, name: company.name }}
                making={makingKinds}
                describedBy={makingHints}
              />
            </ClientMessages>
          ) : (
            <RowAction
              action={makeCopyAction}
              fields={{ company: company.slug }}
              label={t('make')}
              variant="primary"
              disabled={allMaking}
              focusableWhenDisabled
              describedBy={makingHints}
              confirmFirst
            />
          )
        }
      >
        <div className="flex flex-col gap-4">
          {refused && <RefusedAlert message={t('refused', { reason: refused })} />}
          <p className={cn('text-sm text-muted-foreground', readableWidth)}>{t('careful')}</p>
          {copies.length === 0 ? (
            <EmptyState
              icon={Archive}
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          ) : (
            <ul
              aria-label={t('list')}
              className="divide-y divide-border border-t border-border [&>li]:py-4 [&>li:last-child]:pb-0"
            >
              {copies.map((copy) => (
                <li
                  key={copy.id}
                  className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                      <time dateTime={copy.createdAt.toISOString()}>
                        {times.dateTime(copy.createdAt)}
                      </time>
                      {copy.kind === 'staff' && <Badge>{t('kind.staff.label')}</Badge>}
                      {copy.state === 'making' && <Badge tone="accent">{t('state.making')}</Badge>}
                      {copy.state === 'failed' && <Badge tone="danger">{t('state.failed')}</Badge>}
                    </p>
                    <p className="text-sm wrap-anywhere text-muted-foreground">
                      {copy.askedBy === null
                        ? t('askedBySomeone')
                        : t('askedBy', { name: copy.askedBy })}
                    </p>
                    {copy.state === 'making' && (
                      <p
                        id={`company-copy-making-${copy.id}`}
                        className="text-sm text-muted-foreground"
                      >
                        {t('making')}
                      </p>
                    )}
                    {copy.state === 'failed' && (
                      <p className="text-sm text-muted-foreground">{t('failed')}</p>
                    )}
                    {copy.state === 'ready' && copy.endsAt && (
                      <p className="text-sm text-muted-foreground">
                        {t('ready', {
                          requests: copy.requests,
                          tasks: copy.tasks,
                          size: formatFileSize(copy.size, locale),
                          until: times.dateTime(copy.endsAt),
                        })}
                      </p>
                    )}
                  </div>
                  {copy.state === 'ready' && !signedInAs && (
                    <ul className="flex shrink-0 flex-col gap-2">
                      {Array.from({ length: copy.parts }, (_, index) => index + 1).map((part) => (
                        <li key={part}>
                          <DownloadLink
                            href={companyCopyPath(company.slug, copy.id, part)}
                            mayLeave
                          >
                            <span aria-hidden="true">
                              {t('download', { parts: copy.parts, part })}
                            </span>
                            <span className="sr-only">
                              {t('downloadWhich', {
                                parts: copy.parts,
                                part,
                                time: times.dateTime(copy.createdAt),
                              })}
                            </span>
                          </DownloadLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </RecentConfirmationProvider>
  );
}

/**
 * A company's Data tab.
 */
export default function CompanyDataPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/data'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <CompanyData params={params} searchParams={searchParams} />
    </Suspense>
  );
}
