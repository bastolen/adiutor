/**
 * @file The Apps card on the Manage tab of a user's page (decision 0086): the
 * apps the user allowed to act as them through the API, each with a
 * Disconnect button, for staff Admins on someone else's page. The user is
 * told by email when a staff member disconnects one. Text from
 * `admin.user.apps`.
 */
import { Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import IconRow from '@/components/ui/icon-row';
import RowAction from '@/components/ui/row-action';
import formatDate from '@/lib/format';
import { CONNECTION_IDLE_DAYS } from '@/lib/oauth';
import type { ConnectionView } from '@/server/oauth';

import { disconnectUserAppAction } from '../actions';

/**
 * Lists the user's connected apps, newest first.
 *
 * @param props - Component props.
 * @param props.userName - The user's name, for the confirmation.
 * @param props.connections - Their live connections.
 * @param props.timeZone - The reader's time zone.
 */
export default function AppsCard({
  userName,
  connections,
  timeZone,
}: {
  userName: string;
  connections: readonly ConnectionView[];
  timeZone: string;
}) {
  const t = useTranslations('admin.user.apps');
  const locale = useLocale();
  return (
    <Card
      id="user-apps"
      title={t('title')}
      description={t('description', { days: CONNECTION_IDLE_DAYS })}
      flush
    >
      {connections.length === 0 ? (
        <p className="border-t border-border px-6 py-4 text-sm text-muted-foreground">
          {t('none')}
        </p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {connections.map((connection) => (
            <IconRow
              key={connection.id}
              icon={<Plug className="size-4" />}
              iconClassName="text-muted-foreground"
              title={connection.appName}
              truncateTitle
              control={
                <RowAction
                  action={disconnectUserAppAction}
                  fields={{ connection: connection.id }}
                  label={t('disconnect')}
                  ariaLabel={t('disconnectNamed', { name: connection.appName })}
                  variant="danger-subtle"
                  confirm={{
                    title: t('disconnectTitle', { name: connection.appName }),
                    description: t('disconnectDescription', {
                      name: connection.appName,
                      user: userName,
                    }),
                  }}
                  doneMessage={t('disconnected', { name: connection.appName })}
                />
              }
            >
              {connection.company !== null && (
                <>
                  {t('company', { company: connection.company })}
                  {' · '}
                </>
              )}
              {connection.scopes.includes('write') ? t('changes') : t('reads')}
              {' · '}
              {t('connected', { date: formatDate(connection.createdAt, locale, timeZone) })}
              {' · '}
              {connection.expiresAt
                ? t('endsOn', { date: formatDate(connection.expiresAt, locale, timeZone) })
                : t('endsNever')}
              {' · '}
              {t('lastUsed', { date: formatDate(connection.lastUsedAt, locale, timeZone) })}
            </IconRow>
          ))}
        </ul>
      )}
    </Card>
  );
}
