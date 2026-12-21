/**
 * @file The Time card of a request's page, under its details (decision
 * 0066): how much time was logged on the request and how much of it counts,
 * and every entry, newest day first, with who worked it, when, what was
 * done and whether it counts. The first few show, then "Show all". It shows
 * while logging time is turned on (`getRequest`'s `time`). The staff get
 * all of it; those who log time get Log time, and Change and Remove on the
 * time they may correct. Time that was changed says so, and shows how it was
 * logged and changed; time shown to the company although it doesn't count
 * says so too. For the staff who read reserved hours, it also says what the
 * company has left of them (decision 0068), and Log time warns once they're
 * used up. Someone at the company gets the time it sees, once there is some
 * (decision 0069): what it counts as (time that doesn't count as it was
 * typed), what was done, who worked it and when, and how much of it is taken
 * off the company's reserved hours. Its text comes from `requests.time`.
 */
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import ShowMoreList from '@/components/ui/show-more-list';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import getReaderTimes from '@/lib/i18n/request-times';
import { KEEP_TIME_WORKER } from '@/lib/requests';
import type {
  CompanyTimeView,
  RequestDetail,
  RequestTimeView,
  TimeEntryView,
  TimeVersionView,
} from '@/server/requests';

import { personName, requestSideNames } from '../../_requests/request-person';
import SignedInAsMark from '../../_requests/signed-in-as-mark';
import { removeTimeAction } from './actions';
import ChangeTimeDialog from './change-time-dialog';
import EditedMark from './edited-mark';
import LogTimeDialog from './log-time-dialog';
import type { TimeWorkerChoice } from './time-fields';

/** How many entries the card shows until "Show all" is pressed. */
export const TIME_SHOWN = 5;

/** What an entry or one of its versions shows: the time, what was done, who worked it and when. */
type TimeShown = Pick<
  TimeEntryView,
  'roundedMinutes' | 'minutes' | 'counts' | 'shown' | 'description' | 'worker' | 'day'
>;

/**
 * Makes the renderer of the `<link>` tag in what the company has left: a
 * link, inside the sentence, to its Hours tab. Defined outside the card, so
 * React never sees a new component type on a render.
 *
 * @param slug - The company's URL name.
 * @returns The renderer `t.rich` takes for the tag.
 */
function hoursLink(slug: string) {
  return function HoursLink(chunks: ReactNode) {
    return <TextLink href={`/companies/${encodeURIComponent(slug)}/hours`}>{chunks}</TextLink>;
  };
}

/**
 * Builds the Time card as someone at the company sees it: how much of the
 * time it sees is taken off its reserved hours, and each entry with what it
 * counts as (time that doesn't count as it was typed, marked so), what was
 * done, and who worked it on which day.
 *
 * @param detail - The request, as its reader gets it.
 * @param time - The time the company sees.
 * @returns The card.
 */
async function companyTimeCard(detail: RequestDetail, time: CompanyTimeView) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('requests.time'),
    getTranslations('common.duration'),
    getLocale(),
  ]);
  const names = requestSideNames(detail);
  const company = detail.company?.name ?? '';
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  return (
    <Card id="time" title={t('title')} description={t('companyDescription', { company })}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-foreground">
          {t('companyTotal', {
            kind: time.countedMinutes === 0 ? 'none' : 'some',
            total: duration(time.countedMinutes),
            company,
          })}
        </p>
        <ShowMoreList
          label={t('listLabel')}
          shown={TIME_SHOWN}
          moreLabel={t('showAll', { count: time.count })}
          items={time.entries.map((entry) => ({
            key: entry.id,
            content: (
              <div className="flex flex-col gap-0.5 border-t border-border py-2">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                  {duration(entry.minutes)}
                  {!entry.counts && <Badge>{t('notCounted')}</Badge>}
                </p>
                <p className="text-sm wrap-anywhere text-foreground">{entry.description}</p>
                <p className="text-xs wrap-anywhere text-muted-foreground">
                  {t('workedBy', {
                    name: personName(entry.worker, names),
                    day: formatCalendarDay(entry.day, locale),
                  })}
                </p>
              </div>
            ),
          }))}
        />
      </div>
    </Card>
  );
}

/**
 * The Time card.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.time - The time logged on it, as the staff or someone at the company sees it.
 * @param props.workers - Who the reader may log time for, for staff Admins and Managers; empty
 *   for everyone else.
 */
export default async function RequestTime({
  detail,
  time,
  workers,
}: {
  detail: RequestDetail;
  time: RequestTimeView | CompanyTimeView;
  workers: readonly TimeWorkerChoice[];
}) {
  if (time.audience === 'company') {
    return companyTimeCard(detail, time);
  }
  const [t, tDuration, locale, times] = await Promise.all([
    getTranslations('requests.time'),
    getTranslations('common.duration'),
    getLocale(),
    getReaderTimes(),
  ]);
  const names = requestSideNames(detail);
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  const { company } = detail;
  /**
   * The lines of logged time: how long (and "Not counted" where time can
   * count), what was done, who worked it on which day, with what follows
   * that line, and the time as typed when rounding changed it.
   *
   * @param shown - The time, as it is or as a version left it.
   * @param afterWorker - What follows who worked it, e.g. the "Changed" mark.
   * @returns The lines.
   */
  const timeLines = (shown: TimeShown, afterWorker: ReactNode = null) => (
    <>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
        {duration(shown.roundedMinutes)}
        {time.mayCount && !shown.counts && <Badge>{t('notCounted')}</Badge>}
        {shown.shown && company && <Badge>{t('shown', { company: company.name })}</Badge>}
      </p>
      <p className="text-sm wrap-anywhere text-foreground">{shown.description}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs wrap-anywhere text-muted-foreground">
        <span>
          {t('workedBy', {
            name: personName(shown.worker, names),
            day: formatCalendarDay(shown.day, locale),
          })}
        </span>
        {afterWorker}
      </p>
      {shown.minutes !== shown.roundedMinutes && (
        <p className="text-xs text-muted-foreground">
          {t('typed', { time: duration(shown.minutes) })}
        </p>
      )}
    </>
  );
  /**
   * How changed time was logged and changed, newest first, the time as it
   * is now marked as such, each with who did it and when: the content of
   * the "Changed" mark's dialog.
   *
   * @param versions - The versions, newest first.
   * @returns The list.
   */
  const timeVersions = (versions: TimeVersionView[]) => (
    <ol className="flex flex-col gap-5">
      {versions.map((version, index) => (
        // eslint-disable-next-line react/no-array-index-key -- Versions only ever come newest first, and none has an ID of its own on the page.
        <li key={index} className="flex flex-col gap-2">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {t('versionLine', {
              change: version.change,
              name: personName(version.by, names),
              time: times.dateTime(version.at),
            })}
            {index === 0 && <Badge>{t('versionCurrent')}</Badge>}
          </p>
          {version.signedInAs && (
            <p className="text-xs">
              <SignedInAsMark
                mark={version.signedInAs}
                author={version.by}
                names={names}
                separated={false}
              />
            </p>
          )}
          <div className="flex flex-col gap-0.5 rounded-lg bg-muted px-3 py-2">
            {timeLines(version)}
          </div>
        </li>
      ))}
    </ol>
  );
  /** How the totals read: all of it counts, some of it, none of it, or none can (an internal request). */
  let kind: 'internal' | 'all' | 'none' | 'some' = 'some';
  if (!time.mayCount) {
    kind = 'internal';
  } else if (time.countedMinutes === time.totalMinutes) {
    kind = 'all';
  } else if (time.countedMinutes === 0) {
    kind = 'none';
  }
  const givenTo = time.mayLogForOthers ? workers : [];
  const { balance } = time;
  // Time can count, and be shown, only on a company's request.
  const countsFor = time.mayCount && company ? company.name : null;
  /** What the company has left of its reserved hours, for the staff who read them. */
  const balanceLine = balance && company && (
    <p className="text-sm text-foreground">
      {t.rich('companyBalance', {
        kind: balance.left < 0 ? 'over' : balance.level,
        company: company.name,
        time: duration(Math.abs(balance.left)),
        link: hoursLink(company.slug),
      })}
    </p>
  );
  // Log time warns once they're used up: a bundle has started and nothing is left.
  const usedUp = balance?.level === 'usedUp';
  /**
   * The words that say which time a control is about, for its accessible name.
   *
   * @param entry - The time.
   * @returns Its time, who worked it and the day.
   */
  const which = (entry: TimeEntryView) => ({
    time: duration(entry.roundedMinutes),
    name: personName(entry.worker, names),
    day: formatCalendarDay(entry.day, locale),
  });

  return (
    <Card
      id="time"
      title={t('title')}
      actions={
        time.mayLog && (
          <LogTimeDialog
            request={detail.number}
            timeZone={time.dayZone}
            rounding={time.rounding}
            countsByDefault={time.countsByDefault}
            company={countsFor}
            workers={givenTo}
            usedUpOf={usedUp && company ? company.name : null}
          />
        )
      }
    >
      {time.count === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{t('none')}</p>
          {balanceLine}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {balanceLine}
          <p className="text-sm text-foreground">
            {t('total', {
              kind,
              total: duration(time.totalMinutes),
              counted: duration(time.countedMinutes),
            })}
          </p>
          <ShowMoreList
            label={t('listLabel')}
            shown={TIME_SHOWN}
            moreLabel={t('showAll', { count: time.count })}
            items={time.entries.map((entry) => {
              const latest = entry.versions?.[0];
              // Someone no longer among the choices (who left, or whose account is gone) is kept.
              const workerId = entry.worker.userId;
              const among = workerId !== null && givenTo.some(({ id }) => id === workerId);
              return {
                key: entry.id,
                content: (
                  <div className="flex flex-col gap-0.5 border-t border-border py-2">
                    {timeLines(
                      entry,
                      entry.versions && latest && (
                        <>
                          <span aria-hidden="true">·</span>
                          <EditedMark
                            of="time"
                            editedAt={latest.at}
                            versions={timeVersions(entry.versions)}
                          />
                        </>
                      ),
                    )}
                    {entry.mayChange && (
                      <div className="flex flex-wrap gap-2 pt-1.5">
                        <ChangeTimeDialog
                          request={detail.number}
                          time={entry.id}
                          version={entry.version}
                          label={t('changeLabel', which(entry))}
                          timeZone={time.dayZone}
                          rounding={entry.rounding}
                          company={countsFor}
                          workers={givenTo}
                          values={{
                            worker: among ? workerId : KEEP_TIME_WORKER,
                            ...(!among && {
                              keptWorker: entry.worker.name ?? t('workerUnnamed'),
                            }),
                            day: entry.day,
                            minutes: entry.minutes,
                            description: entry.description,
                            counts: entry.counts,
                            shown: entry.shown,
                          }}
                        />
                        <RowAction
                          action={removeTimeAction}
                          fields={{
                            request: String(detail.number),
                            time: entry.id,
                            version: String(entry.version),
                          }}
                          label={t('remove')}
                          ariaLabel={t('removeLabel', which(entry))}
                          variant="danger-subtle"
                          confirm={{
                            title: t('removeTitle'),
                            description: t('removeDescription', which(entry)),
                            confirmLabel: t('removeConfirm'),
                          }}
                          allowedWhileSignedInAs
                        />
                      </div>
                    )}
                  </div>
                ),
              };
            })}
          />
        </div>
      )}
    </Card>
  );
}
