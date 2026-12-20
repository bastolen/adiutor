/**
 * @file A company's SLA tab, served at `/companies/[companyId]/sla`
 * (decision 0061): the SLA's name, its times per request type (with the business
 * hours or working days and the closed days, when a time is counted with them), and its report (deadlines met
 * and missed per month and per type, `?type=` narrowing it). The staff see it
 * once there is any SLA (`slasInUse`), and those who edit companies
 * (`company:update`) choose the SLA here; the company's people see it once the
 * company has an SLA (`getCompanySla` gives everyone else the 404 page).
 */
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import { readableWidth } from '@/components/ui/styles';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatCalendarDay, formatList, formatWeekday } from '@/lib/format';
import getReaderTimes from '@/lib/i18n/request-times';
import { type SearchParams, searchParam } from '@/lib/search-params';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { companyPermissionMetadata } from '@/server/page-metadata';
import { listRequestTypes } from '@/server/requests';
import { type CompanySlaView, getCompanySla, getSlaReport } from '@/server/slas';

import ReportTypeMenu from '../../../_slas/report-type-menu';
import SlaReportCard from '../../../_slas/sla-report';
import { setCompanySlaAction } from './actions';

/**
 * Page metadata: "SLA" in the company's title template for those who may
 * read its requests (also over the 404 page a company's people get while it
 * has no SLA, and the staff while there is no SLA at all, which tells neither
 * anything new), and the 404 page's title for
 * everyone else.
 */
// i18n-check t('companies.sla.title')
// i18n-check t('common.duration.text')
export const generateMetadata = companyPermissionMetadata('requests:view', 'companies.sla.title');

/**
 * Loads a company's SLA, showing the 404 page when the reader may not see it.
 *
 * @param lookup - The lookup.
 * @returns The company's SLA.
 */
async function orNotFound(lookup: Promise<CompanySlaView>): Promise<CompanySlaView> {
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
 * Loads and shows the company's SLA and its report.
 *
 * @param props - Component props.
 * @param props.params - Route parameters.
 * @param props.searchParams - The page's query parameters: the report's `type`.
 */
async function CompanySla({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId }, query] = await Promise.all([params, searchParams]);
  const { actor, company, permissions } = await requireCompanyAccess(companyId, 'requests:view');
  const [view, types, t, tSlas, tDuration, locale, times] = await Promise.all([
    orNotFound(getCompanySla(appContext, actor, { company: company.id })),
    listRequestTypes(appContext, actor),
    getTranslations('slas.company'),
    getTranslations('slas'),
    getTranslations('common.duration'),
    getLocale(),
    getReaderTimes(),
  ]);
  // The report narrowed to a type only when it's one of the types.
  const reportType = types.find(({ key }) => key === searchParam(query.type))?.key ?? null;
  const report = await getSlaReport(appContext, actor, { company: company.id, type: reportType });
  const tabPath = `/companies/${encodeURIComponent(company.slug)}/sla`;
  const staff = permissions.has('requests:view-internal');
  /**
   * A time as the reader's language writes it, e.g. "1 h 30 min".
   *
   * @param minutes - The time in minutes.
   * @returns The time.
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  const targets = new Map(view.sla?.targets.map((target) => [target.type, target]));
  const listed = types.filter(({ key }) => targets.has(key));
  const hours = view.businessHours;
  // The calendar is only worth telling when a listed time is counted with it: the business hours,
  // or else the working days alone.
  const countings = listed.map(({ key }) => targets.get(key)?.counting);
  const calendarFor = (['business_hours', 'working_days'] as const).find((counting) =>
    countings.includes(counting),
  );
  return (
    <>
      <Card
        id="company-sla"
        title={t('title')}
        description={staff ? t('descriptionStaff', { company: company.name }) : t('description')}
        flush
      >
        <SettingList>
          <SettingRow
            name={t('current')}
            value={
              view.sla ? (
                <span className="flex flex-wrap items-center gap-2">
                  {view.sla.name}
                  {staff && view.sla.archived && <Badge>{t('archived')}</Badge>}
                </span>
              ) : (
                t('noSla')
              )
            }
            note={view.sla ? null : t('none', { company: company.name })}
          >
            {view.choices && (
              <SettingDialog
                name={t('current')}
                description={t('descriptionStaff', { company: company.name })}
                action={setCompanySlaAction}
                saveLabel={t('save')}
              >
                <input type="hidden" name="company" value={company.id} />
                <SelectField
                  label={t('choose')}
                  name="sla"
                  options={[
                    { value: 'none', label: t('noSla') },
                    ...view.choices.map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                  defaultValue={view.sla?.id ?? 'none'}
                />
              </SettingDialog>
            )}
          </SettingRow>
        </SettingList>
      </Card>

      {view.sla && (
        <Card id="sla-times" title={t('timesTitle')} description={t('otherTypes')}>
          {listed.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noTimes')}</p>
          ) : (
            <ul aria-label={t('timesTitle')} className="-mt-3 divide-y divide-border">
              {listed.map((type) => {
                const target = targets.get(type.key);
                if (!target) {
                  return null;
                }
                return (
                  <li key={type.key} className="flex flex-col gap-1 py-3">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere text-foreground">
                      {type.name}
                      <Badge>{tSlas('counting', { counting: target.counting })}</Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {target.responseMinutes === null
                        ? t('noResponse')
                        : t('response', { time: duration(target.responseMinutes) })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {target.resolutionMinutes === null
                        ? t('noResolution')
                        : t('resolution', { time: duration(target.resolutionMinutes) })}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
          {calendarFor && (
            <div className="flex flex-col gap-2 border-t border-border pt-4 text-sm text-muted-foreground">
              <p className={readableWidth}>
                {t('calendar', {
                  counting: calendarFor,
                  days: formatList(
                    hours.workingDays.map((day) => formatWeekday(day, locale)),
                    locale,
                  ),
                  opens: times.clockTime(hours.opensAt),
                  closes: times.clockTime(hours.closesAt),
                  zone: view.timeZone,
                })}
              </p>
              {view.closedDays.length > 0 && (
                <>
                  <p id="sla-closed-days">{t('closedDays')}</p>
                  <ul aria-labelledby="sla-closed-days" className="flex flex-wrap gap-x-6 gap-y-1">
                    {view.closedDays.map(({ day, name }) => (
                      <li key={day} className="wrap-anywhere">
                        {t('closedDay', { date: formatCalendarDay(day, locale), name })}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </Card>
      )}

      <SlaReportCard
        id="sla-report"
        report={report}
        listPath={`/companies/${encodeURIComponent(company.slug)}`}
        filters={
          <ReportTypeMenu
            types={types}
            chosen={reportType}
            hrefFor={(type) =>
              `${tabPath}${type ? `?${new URLSearchParams({ type }).toString()}` : ''}#sla-report`
            }
          />
        }
      />
    </>
  );
}

/**
 * A company's SLA tab.
 */
export default function CompanySlaPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/sla'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <CompanySla params={params} searchParams={searchParams} />
    </Suspense>
  );
}
