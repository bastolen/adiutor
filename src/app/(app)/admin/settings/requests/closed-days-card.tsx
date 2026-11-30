/**
 * @file The card with the closed days for SLAs, on the Requests tab of
 * Settings: every closed day, the latest first, sorted and paginated
 * (`SLA_CLOSED_DAYS_TABLE`, the page's only table), with Remove for each
 * and the button to add one. Its text comes from
 * `admin.settings.requests.closedDays` (the dialog's through `ClientMessages`).
 */
import { CalendarOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { paginationFooter } from '@/components/ui/pagination';
import RowAction from '@/components/ui/row-action';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { formatCalendarDay } from '@/lib/format';
import type { TableLinks } from '@/lib/tables/page-url';
import type { Paged } from '@/lib/tables/table-state';
import type { SlaClosedDaySort } from '@/lib/tables/tables';
import type { ClosedDayView } from '@/server/slas';

import { removeClosedDayAction } from './actions';
import AddClosedDayDialog from './add-closed-day-dialog';

/** Props for {@link ClosedDaysCard}. */
interface ClosedDaysCardProps {
  /** The page of closed days to show. */
  days: Paged<ClosedDayView>;
  /** The table's links (sorts and pages). */
  table: TableLinks<SlaClosedDaySort>;
}

/**
 * The closed days, or that there are none. A day stays after it has
 * passed, since requests raised before it are counted without it; removing
 * one asks first, and focus then goes to the card's heading (`RowAction`).
 */
export default function ClosedDaysCard({ days, table }: ClosedDaysCardProps) {
  const t = useTranslations('admin.settings.requests.closedDays');
  const locale = useLocale();
  return (
    <Card
      id="closed-days"
      title={t('title')}
      description={t('description')}
      actions={
        <>
          {days.total > 0 && <SortMenu label={t('rows')} options={table.sortOptions()} />}
          <AddClosedDayDialog />
        </>
      }
      flush={days.total > 0}
      footer={paginationFooter(table, days, t('rows'))}
    >
      {days.total === 0 ? (
        <EmptyState
          icon={CalendarOff}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <Table caption={table.caption(t('caption'), days)}>
          <thead>
            <tr>
              <Th aria-sort={table.ariaSort('date')}>{t('date')}</Th>
              <Th>{t('name')}</Th>
              <Th>
                <span className="sr-only">{t('actions')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {days.items.map((day) => {
              const date = formatCalendarDay(day.day, locale);
              return (
                <Tr key={day.id}>
                  <Td className="whitespace-nowrap">
                    <time dateTime={day.day}>{date}</time>
                  </Td>
                  <Td className="wrap-anywhere">{day.name}</Td>
                  <Td className="text-right">
                    <RowAction
                      action={removeClosedDayAction}
                      fields={{ closedDay: day.id }}
                      label={t('remove')}
                      ariaLabel={t('removeLabel', { name: day.name, date })}
                      variant="danger-subtle"
                      confirm={{
                        title: t('removeTitle', { name: day.name }),
                        description: t('removeDescription', { date }),
                        confirmLabel: t('removeConfirm'),
                      }}
                    />
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
