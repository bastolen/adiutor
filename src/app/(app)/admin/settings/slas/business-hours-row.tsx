/**
 * @file The row with the business hours SLA times are counted in (decisions
 * 0061 and 0083), on the SLAs tab of Settings and in the guided setup. Its
 * text comes from `admin.settings.slas` (the dialog's through
 * `ClientMessages`), and the hours in words from `slas.company`, as a company
 * reads them.
 */
import { useLocale, useTranslations } from 'next-intl';

import SettingRow from '@/components/ui/setting-row';
import { formatList, formatWeekday } from '@/lib/format';
import useReaderTimes from '@/lib/i18n/reader-times';
import type { BusinessHours } from '@/lib/slas';

import BusinessHoursDialog from './business-hours-dialog';

/**
 * The row, with the dialog that changes the hours.
 *
 * @param props - Component props.
 * @param props.hours - The business hours and working days.
 * @param props.timeZone - The zone they're in: Adiutor's default.
 * @returns The row, for a `SettingList`.
 */
export default function BusinessHoursRow({
  hours,
  timeZone,
}: {
  hours: BusinessHours;
  timeZone: string;
}) {
  const t = useTranslations('admin.settings.slas.businessHours');
  const tHours = useTranslations('slas.company');
  const locale = useLocale();
  const times = useReaderTimes();
  return (
    <SettingRow
      name={t('title')}
      value={tHours('hours', {
        days: formatList(
          hours.workingDays.map((day) => formatWeekday(day, locale)),
          locale,
        ),
        opens: times.clockTime(hours.opensAt),
        closes: times.clockTime(hours.closesAt),
        zone: timeZone,
      })}
    >
      <BusinessHoursDialog hours={hours} timeZone={timeZone} />
    </SettingRow>
  );
}
