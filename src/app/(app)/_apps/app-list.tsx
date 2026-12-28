/**
 * @file The list of apps, as the Apps card on Settings' Integrations tab:
 * each app with who it's for, where it runs, what it may ask for and how many people
 * connected it, and the button to add one. Its text comes from
 * `apps` (the dialog's through `ClientMessages`).
 */
import { AppWindow } from 'lucide-react';
import { useTranslations } from 'next-intl';

import Alert from '@/components/ui/alert';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import TextLink from '@/components/ui/text-link';
import type { AppView } from '@/server/oauth';

import AddAppDialog from './add-app-dialog';

/** Props for {@link AppList}. */
interface AppListProps {
  /** The registered apps, by name. */
  apps: readonly AppView[];
  /** Whether access tokens (the API) are on: apps can't connect while they're off. */
  apiOn: boolean;
  /** The name users see for the staff (`staff.name`), for the empty state. */
  staff: string;
}

/**
 * The list. Apps are a short list the staff name, so they're a list rather
 * than a table that sorts and pages. Each shows its name (a link to its
 * page), who it's for, where it runs, what it may ask for and how many people connected it.
 * While access tokens are off, a note says apps can't connect yet.
 */
export default function AppList({ apps, apiOn, staff }: AppListProps) {
  const t = useTranslations('apps');
  return (
    <Card
      id="oauth-apps"
      title={t('card.title')}
      description={t('card.description')}
      actions={<AddAppDialog />}
    >
      {!apiOn && <Alert tone="warning">{t('card.apiOff')}</Alert>}
      {apps.length === 0 ? (
        <EmptyState icon={AppWindow} title={t('card.empty', { staff })} />
      ) : (
        <ul aria-label={t('card.listLabel')} className="-my-3 divide-y divide-border">
          {apps.map((app) => (
            <li key={app.id} className="flex min-w-0 flex-col gap-1 py-3">
              <p className="text-sm font-medium wrap-anywhere text-foreground">
                <TextLink href={`/admin/settings/apps/${encodeURIComponent(app.id)}`}>
                  {app.name}
                </TextLink>
              </p>
              <p className="text-sm text-muted-foreground">
                {t('summary', {
                  audience: t(`audience.${app.audience}`),
                  kind: t(`kind.${app.kind}`),
                  access: t(app.scopes.includes('write') ? 'access.write' : 'access.read'),
                })}
              </p>
              <p className="text-sm text-muted-foreground">
                {t('connections', { count: app.connections })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
