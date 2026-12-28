/**
 * @file The Apps card on the Security page (decision 0086): the apps the
 * person allowed to act as them through the API, each with what it may do,
 * when it was connected, when it ends and when it was last used, and a
 * Disconnect button. Shown only while a staff Admin allows the API. Apps
 * are registered by staff Admins, or by a company's Admins for their company
 * (decision 0106), and connect from the app itself, so the card has no button
 * that adds one. Its text comes from
 * `account.security.apps`.
 */
'use client';

import { Plug } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import IconRow from '@/components/ui/icon-row';
import RowAction from '@/components/ui/row-action';
import formatDate from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import { CONNECTION_IDLE_DAYS } from '@/lib/oauth';

import { disconnectAppAction } from './actions';

/** An app connection as the card lists it. */
export interface AppConnectionRow {
  /** The connection's ID. */
  id: string;
  /** The app's name. */
  appName: string;
  /** The company whose own app it is, or `null` for one of the staff's. */
  company: string | null;
  /** Whether the app may change things too (the `write` scope), not only read. */
  changes: boolean;
  /** When the person connected it. */
  createdAt: Date;
  /** The end the person chose, or `null` for none. */
  expiresAt: Date | null;
  /** When the app last used the connection. */
  lastUsedAt: Date;
}

/**
 * Lists the person's connected apps and lets them disconnect one, after
 * asking. A staff member signed in as the user can't change anything.
 *
 * @param props - Component props.
 * @param props.connections - The live connections, newest first.
 */
export default function AppsCard({ connections }: { connections: readonly AppConnectionRow[] }) {
  const t = useTranslations('account.security.apps');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  return (
    <Card
      id="apps"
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
                  action={disconnectAppAction}
                  fields={{ connection: connection.id }}
                  label={t('disconnect')}
                  ariaLabel={t('disconnectNamed', { name: connection.appName })}
                  variant="danger-subtle"
                  confirm={{
                    title: t('disconnectTitle', { name: connection.appName }),
                    description: t('disconnectDescription', { name: connection.appName }),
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
              {connection.changes ? t('changes') : t('reads')}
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
