/**
 * @file The card with an app's details, on its page: its client ID, who
 * it's for, where it runs, what it may ask for, its redirect addresses, how
 * many people connected it and its secret, as rows with the buttons that
 * change them (decision 0083). Its text comes from `apps` (the dialogs'
 * through `ClientMessages`).
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import CopyButton from '@/components/ui/copy-button';
import RelativeTime from '@/components/ui/relative-time';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import type { AppView } from '@/server/oauth';

import EditAppDialog from './edit-app-dialog';
import RenewSecretDialog from './renew-secret-dialog';

/**
 * The details. Editing them (one dialog for the name, who it's for, what it may ask for
 * and the redirect addresses) and renewing the secret need a recent second
 * step, so they ask for it first.
 *
 * @param props - Component props.
 * @param props.app - The app.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 */
export default function AppDetailsCard({ app, company }: { app: AppView; company: string | null }) {
  const t = useTranslations('apps');
  return (
    <Card
      // Both kinds of app page can be kept in the browser at once.
      id={company === null ? 'app' : 'company-app'}
      title={app.name}
      description={t('page.detailsDescription')}
      actions={
        <EditAppDialog
          company={company}
          id={app.id}
          app={{
            name: app.name,
            audience: app.audience,
            scopes: app.scopes,
            redirectUris: app.redirectUris,
          }}
        />
      }
      flush
    >
      <SettingList>
        <SettingRow
          name={t('page.clientId')}
          value={<code className="font-mono wrap-anywhere">{app.id}</code>}
        >
          <CopyButton value={app.id} label={t('page.copyClientId')} size="sm" />
        </SettingRow>
        {app.audience !== 'company' && (
          <SettingRow name={t('page.audience')} value={t(`audience.${app.audience}`)} />
        )}
        <SettingRow name={t('page.kind')} value={t(`kind.${app.kind}`)} />
        <SettingRow
          name={t('page.access')}
          value={t(app.scopes.includes('write') ? 'access.write' : 'access.read')}
        />
        <SettingRow
          name={t('page.redirects')}
          value={
            <ul>
              {app.redirectUris.map((uri) => (
                <li key={uri} className="wrap-anywhere">
                  {uri}
                </li>
              ))}
            </ul>
          }
        />
        <SettingRow
          name={t('page.connections')}
          value={t('connections', { count: app.connections })}
        />
        <SettingRow
          name={t('page.secret')}
          value={
            app.secretStart === null
              ? t('page.secretNone')
              : t('page.secretStart', { start: app.secretStart })
          }
        >
          {app.kind === 'confidential' && <RenewSecretDialog company={company} id={app.id} />}
        </SettingRow>
        <SettingRow name={t('page.added')} value={<RelativeTime date={app.createdAt} />} />
      </SettingList>
    </Card>
  );
}
