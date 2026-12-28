/**
 * @file The card with the people connected to a company's own app, on the
 * app's page (decision 0106): each by name, with what they allowed, when and
 * until when, and a Disconnect button. Text from `apps.people`.
 */
import { Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { paginationFooter } from '@/components/ui/pagination';
import RowAction from '@/components/ui/row-action';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import formatDate from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import { CONNECTION_IDLE_DAYS } from '@/lib/oauth';
import type { TableLinks } from '@/lib/tables/page-url';
import type { Paged } from '@/lib/tables/table-state';
import type { AppConnectionSort } from '@/lib/tables/tables';
import type { AppConnection } from '@/server/oauth';

import disconnectFromAppAction from './actions';

/** Props for {@link AppConnectionsCard}. */
interface AppConnectionsCardProps {
  /** A page of the live connections. */
  connections: Paged<AppConnection>;
  /** The table's sort and page links. */
  table: TableLinks<AppConnectionSort>;
  /** The company's URL name. */
  company: string;
  /** The app. */
  app: { id: string; name: string };
}

/**
 * The table, sortable and paginated. Below tablet width, what they allowed
 * and the dates go under the name. The name links to the person's page only
 * for the staff, who are the ones that get their ID.
 */
export default function AppConnectionsCard({
  connections,
  table,
  company,
  app,
}: AppConnectionsCardProps) {
  const t = useTranslations('apps.people');
  const tAccess = useTranslations('apps.access');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  /**
   * A day as the reader reads it.
   *
   * @param date - The moment.
   * @returns The day.
   */
  const day = (date: Date) => formatDate(date, locale, timeZone);
  return (
    <Card
      id="app-people"
      title={t('title')}
      description={t('description', { days: CONNECTION_IDLE_DAYS })}
      actions={
        connections.total > 0 && <SortMenu label={t('rows')} options={table.sortOptions()} />
      }
      flush
      footer={paginationFooter(table, connections, t('rows'))}
    >
      {connections.total === 0 ? (
        <EmptyState icon={Plug} title={t('empty.title')} description={t('empty.description')} />
      ) : (
        <Table caption={table.caption(t('title'), connections)}>
          <thead>
            <tr>
              <Th aria-sort={table.ariaSort('name')}>{t('columns.name')}</Th>
              <Th className="hidden md:table-cell">{t('columns.access')}</Th>
              <Th aria-sort={table.ariaSort('connected')} className="hidden md:table-cell">
                {t('columns.connected')}
              </Th>
              <Th aria-sort={table.ariaSort('last-used')} className="hidden md:table-cell">
                {t('columns.lastUsed')}
              </Th>
              <Th className="text-right">
                <span className="sr-only">{t('columns.actions')}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {connections.items.map((connection) => {
              const name = connection.name ?? t('unnamed');
              const access = tAccess(connection.scopes.includes('write') ? 'write' : 'read');
              return (
                <Tr key={connection.id}>
                  <Td>
                    <div className="flex min-w-0 flex-col">
                      {connection.userId ? (
                        <TextLink
                          standalone
                          href={`/admin/users/${connection.userId}`}
                          className="font-medium wrap-anywhere"
                        >
                          {name}
                        </TextLink>
                      ) : (
                        <span className="font-medium wrap-anywhere">{name}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {connection.expiresAt
                          ? t('endsOn', { date: day(connection.expiresAt) })
                          : t('endsNever')}
                      </span>
                      <span className="text-xs text-muted-foreground md:hidden">
                        {access}
                        {' · '}
                        {t('connected', { date: day(connection.createdAt) })}
                        {' · '}
                        {t('lastUsed', { date: day(connection.lastUsedAt) })}
                      </span>
                    </div>
                  </Td>
                  <Td className="hidden text-muted-foreground md:table-cell">{access}</Td>
                  <Td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                    {day(connection.createdAt)}
                  </Td>
                  <Td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                    {day(connection.lastUsedAt)}
                  </Td>
                  <Td>
                    <div className="flex justify-end">
                      <RowAction
                        action={disconnectFromAppAction}
                        fields={{ company, app: app.id, connection: connection.id }}
                        label={t('disconnect')}
                        ariaLabel={t('disconnectNamed', { name })}
                        doneMessage={t('disconnected', { name })}
                        variant="danger-subtle"
                        confirm={{
                          title: t('disconnectTitle', { name }),
                          description: connection.you
                            ? t('disconnectYouDescription', { app: app.name })
                            : t('disconnectDescription', { name, app: app.name }),
                        }}
                      />
                    </div>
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
