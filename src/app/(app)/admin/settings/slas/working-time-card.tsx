/**
 * @file The Working time card on the SLAs tab of Settings (decisions 0061
 * and 0083): the business hours as a row, and below it the closed days, both
 * of which SLA times are counted with. Its text comes from
 * `admin.settings.slas` (the dialogs' through `ClientMessages`).
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import { CardSections } from '@/components/ui/card-section';
import { SettingList } from '@/components/ui/setting-row';
import type { BusinessHours } from '@/lib/slas';
import type { TableLinks } from '@/lib/tables/page-url';
import type { Paged } from '@/lib/tables/table-state';
import type { SlaClosedDaySort } from '@/lib/tables/tables';
import type { ClosedDayView } from '@/server/slas';

import BusinessHoursRow from './business-hours-row';
import ClosedDays from './closed-days';

/** Props for {@link WorkingTimeCard}. */
interface WorkingTimeCardProps {
  /** The business hours and working days. */
  hours: BusinessHours;
  /** The zone they're in: Adiutor's default. */
  timeZone: string;
  /** The page of closed days to show. */
  days: Paged<ClosedDayView>;
  /** The closed days' links (sorts and pages). */
  table: TableLinks<SlaClosedDaySort>;
}

/**
 * The card: the row says the working days and the hours in one sentence
 * with the zone, and its dialog changes them.
 */
export default function WorkingTimeCard({ hours, timeZone, days, table }: WorkingTimeCardProps) {
  const t = useTranslations('admin.settings.slas');
  return (
    <Card
      id="working-time"
      title={t('workingTime.title')}
      description={t('workingTime.description')}
      flush
    >
      <SettingList>
        <BusinessHoursRow hours={hours} timeZone={timeZone} />
      </SettingList>
      <CardSections>
        <ClosedDays days={days} table={table} />
      </CardSections>
    </Card>
  );
}
