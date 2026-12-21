/**
 * @file A company's Hours tab, served at `/companies/[companyId]/hours`
 * (decisions 0068 and 0069): what's left of the hours reserved for it
 * (its balance, worked out from its bundles and the counted time), its
 * bundles with what's used and left of each and how each changed, the hours
 * reserved and the time per month (a graph above a table), and the time
 * logged on its requests (a table, `COMPANY_TIME_TABLE`). Every staff
 * role reads it while logging time is on (`hours:view`); staff Admins,
 * Managers and Finance add, change and remove bundles (`hours:manage`). The
 * company's Admins read it once it has a bundle: its bundles without notes
 * or changes, and only the time it sees (per month only what counts).
 * Everyone else gets the 404 page.
 */
import { CalendarClock, Clock } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { paginationFooter } from '@/components/ui/pagination';
import RowAction from '@/components/ui/row-action';
import { PageSkeleton } from '@/components/ui/skeleton';
import SortMenu from '@/components/ui/sort-menu';
import { readableWidth } from '@/components/ui/styles';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import VersionsMark from '@/components/ui/versions-mark';
import { hoursAndMinutes } from '@/lib/calendar';
import cn from '@/lib/cn';
import { formatCalendarDay } from '@/lib/format';
import type { BundleTerms } from '@/lib/hours';
import ClientMessages from '@/lib/i18n/client-messages';
import getReaderTimes from '@/lib/i18n/request-times';
import { formatRequestNumber, requestPath } from '@/lib/requests';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { COMPANY_TIME_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  type BundleValues,
  type BundleView,
  getCompanyHours,
  listCompanyTime,
} from '@/server/hours';
import { companyPermissionMetadata } from '@/server/page-metadata';

import { removeBundleAction } from './actions';
import BundleDialog from './bundle-dialog';
import CompanyHoursMonthsCard from './months-card';

/**
 * Page metadata: "Hours" in the company's title template for those who read
 * reserved hours, the staff and the company's Admins (also over the 404 page
 * while logging time is off or the company has no bundle, which tells them
 * nothing new), and the 404 page's title for everyone else.
 */
// i18n-check t('companies.hours.title')
// i18n-check t('common.duration.text')
export const generateMetadata = companyPermissionMetadata('hours:view', 'companies.hours.title');

/**
 * Waits for a lookup, showing the 404 page when the reader may not see it.
 *
 * @param lookup - The lookup.
 * @returns What it found.
 */
async function orNotFound<T>(lookup: Promise<T>): Promise<T> {
  try {
    return await lookup;
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      notFound();
    }
    throw error;
  }
}

/**
 * Loads and shows the company's reserved hours and its time.
 *
 * @param props - Component props.
 * @param props.params - Route parameters.
 * @param props.searchParams - The page's query parameters: the time table's state.
 */
async function CompanyHours({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId }, query] = await Promise.all([params, searchParams]);
  const { actor, company } = await requireCompanyAccess(companyId, 'hours:view');
  const requested = parseTableState(COMPANY_TIME_TABLE, query);
  const [hours, { time, prefix }, t, tDuration, tTables, locale, times] = await Promise.all([
    orNotFound(getCompanyHours(appContext, actor, { company: company.id })),
    orNotFound(listCompanyTime(appContext, actor, { company: company.id }, requested)),
    getTranslations('companies.hours'),
    getTranslations('common.duration'),
    getTranslations('tables'),
    getLocale(),
    getReaderTimes(),
  ]);
  // The staff read all of it; the company's Admins what the company sees.
  const staff = hours.audience === 'staff';
  const url = createPageUrl(`/companies/${encodeURIComponent(company.slug)}/hours`, {}, tTables);
  const table = url.table(COMPANY_TIME_TABLE, { ...requested, page: time.page });
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  /**
   * A bundle's days in words.
   *
   * @param values - The bundle.
   * @returns From when to when, or from when without a last day.
   */
  const days = (values: BundleValues) =>
    t('days', {
      hasEnd: values.endsOn === null ? 'no' : 'yes',
      start: formatCalendarDay(values.startsOn, locale),
      end: values.endsOn === null ? '' : formatCalendarDay(values.endsOn, locale),
    });
  /**
   * A bundle's reference and note, each when it has one.
   *
   * @param values - The bundle as it is or as a version left it.
   * @returns The lines.
   */
  const referenceAndNote = (values: BundleValues) => (
    <>
      {values.reference !== null && (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {t('reference', { reference: values.reference })}
        </p>
      )}
      {values.note !== null && (
        <p className={cn('text-sm wrap-anywhere text-muted-foreground', readableWidth)}>
          {t('note', { note: values.note })}
        </p>
      )}
    </>
  );
  /**
   * The lines one of a bundle's versions shows: the time reserved, its days,
   * and its reference and note.
   *
   * @param values - The bundle as the version left it.
   * @returns The lines.
   */
  const versionLines = (values: BundleValues) => (
    <>
      <p className="text-sm font-medium text-foreground">{duration(values.minutes)}</p>
      <p className="text-sm text-foreground">{days(values)}</p>
      {referenceAndNote(values)}
    </>
  );
  /**
   * What's used and left of a bundle, or that it was removed.
   *
   * @param bundle - The bundle.
   * @returns The line.
   */
  const usedAndLeft = (bundle: BundleView) => {
    if (bundle.removedAt !== null) {
      return t('removedAt', { time: times.dateTime(bundle.removedAt) });
    }
    if (bundle.use === null) {
      return null;
    }
    const { state, used, left, expired } = bundle.use;
    if (state === 'upcoming') {
      return t('useUpcoming');
    }
    if (state === 'current') {
      return t('useCurrent', { used: duration(used), left: duration(left) });
    }
    return expired > 0
      ? t('useExpired', { used: duration(used), expired: duration(expired) })
      : t('useEnded', { used: duration(used) });
  };
  /**
   * The words that say which bundle a control is about, for its accessible name.
   *
   * @param bundle - The bundle.
   * @returns Its time and first day, and its reference when it has one.
   */
  const which = (bundle: BundleView) => ({
    time: duration(bundle.minutes),
    start: formatCalendarDay(bundle.startsOn, locale),
    hasReference: bundle.reference === null ? 'no' : 'yes',
    reference: bundle.reference ?? '',
  });
  const terms: BundleTerms[] = hours.bundles
    .filter(({ removedAt }) => removedAt === null)
    .map(({ id, minutes, startsOn, endsOn }) => ({ id, minutes, startsOn, endsOn }));
  const usage = hours.usage ?? [];
  const seenEntries = hours.seenEntries ?? [];
  const { balance, level } = hours;

  return (
    <ClientMessages namespaces={['companies.hours']}>
      <Card
        id="hours-balance"
        title={t('balanceTitle')}
        description={t('balanceDescription', { company: company.name })}
      >
        <div className="flex flex-col gap-1">
          {level === 'none' ? (
            <p className="text-sm text-muted-foreground">
              {t('noBalance', { company: company.name })}
            </p>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-2 text-2xl font-semibold text-foreground">
                {balance.left < 0
                  ? t('over', { time: duration(-balance.left) })
                  : t('left', { time: duration(balance.left) })}
                {level === 'low' && <Badge tone="warning">{t('low')}</Badge>}
                {level === 'usedUp' && <Badge tone="danger">{t('usedUp')}</Badge>}
              </p>
              <p className="text-sm text-muted-foreground">
                {t('used', { time: duration(balance.used) })}
              </p>
              {level === 'low' && (
                <p className="text-sm text-muted-foreground">
                  {t('lowHint', { time: duration(hours.lowMinutes) })}
                </p>
              )}
            </>
          )}
          {balance.upcoming > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('upcoming', { time: duration(balance.upcoming) })}
            </p>
          )}
        </div>
      </Card>

      <Card
        id="hours-bundles"
        title={t('bundlesTitle')}
        description={t('bundlesDescription', { audience: hours.audience })}
        actions={
          hours.mayManage && (
            <BundleDialog
              company={company.id}
              companyName={company.name}
              today={hours.today}
              usage={usage}
              others={terms}
              seenEntries={seenEntries}
            />
          )
        }
      >
        {hours.bundles.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={t('bundlesEmptyTitle')}
            description={
              hours.mayManage
                ? t('bundlesEmptyManage', { company: company.name })
                : t('bundlesEmpty', { company: company.name })
            }
          />
        ) : (
          // From tablet width the rows share their columns: the time, the days, what's used and the
          // buttons, with the reference and note below the first three, where a long note has room.
          // On a phone everything is below each other.
          <ul
            aria-label={t('bundlesTitle')}
            className={cn(
              '-my-4 divide-y divide-border md:grid md:gap-x-6',
              hours.mayManage
                ? 'md:grid-cols-[8rem_minmax(0,6fr)_minmax(0,5fr)_auto] xl:grid-cols-[8.5rem_minmax(0,7fr)_minmax(0,5fr)_auto]'
                : 'md:grid-cols-[8rem_minmax(0,6fr)_minmax(0,5fr)] xl:grid-cols-[8.5rem_minmax(0,7fr)_minmax(0,5fr)]',
            )}
          >
            {hours.bundles.map((bundle) => {
              const latest = bundle.versions?.[0];
              const removed = bundle.removedAt !== null;
              return (
                <li
                  key={bundle.id}
                  className="flex flex-col gap-1 py-4 md:col-span-full md:grid md:grid-cols-subgrid md:items-start md:gap-x-6"
                >
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                    {duration(bundle.minutes)}
                    {removed ? (
                      <Badge>{t('removedBadge')}</Badge>
                    ) : (
                      bundle.use && <Badge>{t('state', { state: bundle.use.state })}</Badge>
                    )}
                  </p>
                  <p className="text-sm text-foreground">{days(bundle)}</p>
                  <p className="text-sm text-muted-foreground">{usedAndLeft(bundle)}</p>
                  <div className="flex min-w-0 flex-col gap-1 empty:hidden md:col-span-3 md:col-start-1 md:row-start-2">
                    {referenceAndNote(bundle)}
                    {bundle.versions && latest && (
                      <p className="text-xs text-muted-foreground">
                        <VersionsMark
                          mark={t('changedMark')}
                          when={t('changedAt', {
                            time: times.dateTime(latest.at),
                          })}
                          title={t('versionsTitle')}
                          description={t('versionsDescription')}
                          versions={
                            <ol className="flex flex-col gap-5">
                              {bundle.versions.map((version, index) => (
                                <li key={version.version} className="flex flex-col gap-2">
                                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                    {t('versionLine', {
                                      change: version.change,
                                      name: version.by || t('someone'),
                                      time: times.dateTime(version.at),
                                    })}
                                    {index === 0 && !removed && (
                                      <Badge>{t('versionCurrent')}</Badge>
                                    )}
                                  </p>
                                  <div className="flex flex-col gap-0.5 rounded-lg bg-muted px-3 py-2">
                                    {versionLines(version)}
                                  </div>
                                </li>
                              ))}
                            </ol>
                          }
                        />
                      </p>
                    )}
                  </div>
                  {hours.mayManage && !removed && bundle.version !== null && (
                    <div className="flex flex-wrap gap-2 pt-1.5 md:col-start-4 md:row-span-2 md:row-start-1 md:pt-0">
                      <BundleDialog
                        company={company.id}
                        companyName={company.name}
                        today={hours.today}
                        usage={usage}
                        others={terms.filter(({ id }) => id !== bundle.id)}
                        seenEntries={seenEntries}
                        bundle={{
                          id: bundle.id,
                          version: bundle.version,
                          label: t('changeLabel', which(bundle)),
                          values: {
                            minutes: bundle.minutes,
                            startsOn: bundle.startsOn,
                            endsOn: bundle.endsOn,
                            reference: bundle.reference,
                            note: bundle.note,
                          },
                        }}
                      />
                      <RowAction
                        action={removeBundleAction}
                        fields={{
                          company: company.id,
                          bundle: bundle.id,
                          version: String(bundle.version),
                        }}
                        label={t('remove')}
                        ariaLabel={t('removeLabel', which(bundle))}
                        variant="danger-subtle"
                        confirm={{
                          title: t('removeTitle'),
                          description: t('removeDescription', which(bundle)),
                          confirmLabel: t('removeConfirm'),
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <CompanyHoursMonthsCard
        months={hours.months}
        audience={hours.audience}
        company={company.name}
      />

      <Card
        id="company-time"
        title={t('timeTitle')}
        description={t('timeDescription', {
          audience: hours.audience,
          company: company.name,
        })}
        actions={time.total > 0 && <SortMenu label={t('timeRows')} options={table.sortOptions()} />}
        flush={time.total > 0}
        footer={paginationFooter(table, time, t('timeRows'))}
      >
        {time.total === 0 ? (
          <EmptyState
            icon={Clock}
            title={t('timeEmptyTitle')}
            description={t('timeEmptyDescription', {
              audience: hours.audience,
              company: company.name,
            })}
          />
        ) : (
          <Table caption={table.caption(t('timeCaption', { company: company.name }), time)}>
            <thead>
              <tr>
                <Th aria-sort={table.ariaSort('date')}>{t('date')}</Th>
                <Th>{t('request')}</Th>
                <Th>{t('workedBy')}</Th>
                <Th className="text-right">{t('time')}</Th>
              </tr>
            </thead>
            <tbody>
              {time.items.map((row) => (
                <Tr key={row.id}>
                  <Td className="whitespace-nowrap">
                    <time dateTime={row.day}>{formatCalendarDay(row.day, locale)}</time>
                  </Td>
                  <Td className="wrap-anywhere">
                    <span className="flex flex-col gap-0.5">
                      {row.requestNumber === null ? (
                        // Deleted for good since: its time still counts, without what it was for.
                        <span className="text-muted-foreground">{t('deletedRequest')}</span>
                      ) : (
                        <>
                          <span>
                            <TextLink
                              href={requestPath(formatRequestNumber(prefix, row.requestNumber))}
                              standalone
                            >
                              <span className="font-mono">
                                {formatRequestNumber(prefix, row.requestNumber)}
                              </span>
                            </TextLink>{' '}
                            {row.requestTitle}
                          </span>
                          <span className="text-xs text-muted-foreground">{row.description}</span>
                        </>
                      )}
                    </span>
                  </Td>
                  <Td className="wrap-anywhere">{row.worker || t('someone')}</Td>
                  <Td className="text-right">
                    <span className="flex flex-col items-end gap-0.5">
                      <span className="whitespace-nowrap">{duration(row.minutes)}</span>
                      {!row.counts && <Badge>{t('notCounted')}</Badge>}
                      {staff && row.shown && (
                        <Badge>{t('shownBadge', { company: company.name })}</Badge>
                      )}
                      {row.typedMinutes !== null && row.typedMinutes !== row.minutes && (
                        <span className="text-xs whitespace-nowrap text-muted-foreground">
                          {t('typed', { time: duration(row.typedMinutes) })}
                        </span>
                      )}
                    </span>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </ClientMessages>
  );
}

/**
 * A company's Hours tab.
 */
export default function CompanyHoursPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/hours'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <CompanyHours params={params} searchParams={searchParams} />
    </Suspense>
  );
}
