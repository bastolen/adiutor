/**
 * @file The Dates and deadlines card of a request's page (Dates, on a request
 * without deadlines): when it was raised, when the staff first replied, its
 * SLA and how each of its deadlines stands, and when it last had activity. It stands under Details, which keeps what
 * people work with; a deadline that asks for attention shows there too. Its
 * text comes from `requests.detail` and `requests.deadline`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import DetailRow, { detailList } from '@/components/ui/detail-row';
import RelativeTime from '@/components/ui/relative-time';
import { formatDateTime, formatDuration } from '@/lib/format';
import type { RequestDetail } from '@/server/requests';

import DeadlineValue from './deadline-value';

// i18n-check doesn't follow `tDeadline`, so these name the keys the deadline rows use:
// i18n-check t('requests.deadline.sla')
// i18n-check t('requests.deadline.kind')

/**
 * The Dates and deadlines card, for every reader and without controls. The
 * first response is how long the staff took to reply for the first time,
 * with the moment itself on hover; a request the staff raised themselves has
 * none to wait for. The SLA and its deadlines show while the request has any,
 * and only then is the card called Dates and deadlines.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 */
export default async function RequestDates({ detail }: { detail: RequestDetail }) {
  const [t, tDeadline, locale, timeZone] = await Promise.all([
    getTranslations('requests.detail'),
    getTranslations('requests.deadline'),
    getLocale(),
    getTimeZone(),
  ]);

  // The title names deadlines only on a request that has them (or its SLA's name).
  const hasDeadlines = detail.deadlines.slaName !== null || detail.deadlines.deadlines.length > 0;

  return (
    <Card title={hasDeadlines ? t('dates') : t('datesOnly')}>
      <dl className={detailList}>
        <DetailRow term={t('raised')}>
          <time dateTime={detail.createdAt.toISOString()}>
            {formatDateTime(detail.createdAt, locale, timeZone)}
          </time>
        </DetailRow>
        {/* The staff's own request has no first response to wait for. */}
        {detail.raisedBy.side === 'company' && (
          <DetailRow term={t('firstResponse')}>
            {detail.firstResponseAt ? (
              <time
                dateTime={detail.firstResponseAt.toISOString()}
                title={formatDateTime(detail.firstResponseAt, locale, timeZone)}
              >
                {t('firstResponseAfter', {
                  duration: formatDuration(
                    detail.firstResponseAt.getTime() - detail.createdAt.getTime(),
                    locale,
                  ),
                })}
              </time>
            ) : (
              <span className="text-muted-foreground">{t('noResponse')}</span>
            )}
          </DetailRow>
        )}
        {detail.deadlines.slaName && (
          <DetailRow term={tDeadline('sla')}>{detail.deadlines.slaName}</DetailRow>
        )}
        {detail.deadlines.deadlines.map((deadline) => (
          <DetailRow key={deadline.kind} term={tDeadline('kind', { kind: deadline.kind })}>
            <DeadlineValue deadline={deadline} locale={locale} timeZone={timeZone} />
          </DetailRow>
        ))}
        <DetailRow term={t('lastActivity')}>
          <RelativeTime date={detail.lastActivityAt} />
        </DetailRow>
      </dl>
    </Card>
  );
}
