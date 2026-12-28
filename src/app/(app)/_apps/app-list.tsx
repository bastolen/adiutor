/**
 * @file The list of apps, as the Apps card on Settings' Integrations tab
 * and a company's Apps tab:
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
import { appPath, APPS_CARD } from './paths';

/** Props for {@link AppList}. */
interface AppListProps {
  /** The apps, in the order they were added. */
  apps: readonly AppView[];
  /** The company whose own apps they are, or `null` for the staff's. */
  company: { slug: string; name: string; deactivated: boolean } | null;
  /**
   * Whether access tokens (the API) are on: apps can't connect while they're off. A company's
   * page shows only while they're on.
   */
  apiOn?: boolean;
  /** The name users see for the staff (`staff.name`), for the empty state of the staff's own. */
  staff?: string;
}

/**
 * The list. Apps are a short list their Admins name, so they're a list rather
 * than a table that sorts and pages. Each shows its name (a link to its
 * page), who it's for (the staff's own), where it runs, what it may ask for
 * and how many people connected it. A note says why apps can't connect: while
 * access tokens are off, or while the company is deactivated, when none can
 * be added either.
 */
export default function AppList({ apps, company, apiOn = true, staff = '' }: AppListProps) {
  const t = useTranslations('apps');
  const slug = company?.slug ?? null;
  /**
   * What the app is, in one line.
   *
   * @param app - The app.
   * @returns Who it's for, where it runs and what it may ask for.
   */
  const summary = (app: AppView) => {
    const kind = t(`kind.${app.kind}`);
    const access = t(app.scopes.includes('write') ? 'access.write' : 'access.read');
    return app.audience === 'company'
      ? t('company.summary', { kind, access })
      : t('summary', { audience: t(`audience.${app.audience}`), kind, access });
  };
  return (
    <Card
      id={company ? APPS_CARD.company : APPS_CARD.staff}
      title={t('card.title')}
      description={
        company ? t('company.description', { company: company.name }) : t('card.description')
      }
      actions={!company?.deactivated && <AddAppDialog company={slug} />}
    >
      {!apiOn && <Alert tone="warning">{t('card.apiOff')}</Alert>}
      {company?.deactivated && <Alert tone="warning">{t('company.deactivated')}</Alert>}
      {apps.length === 0 ? (
        <EmptyState
          icon={AppWindow}
          title={
            company ? t('company.empty', { company: company.name }) : t('card.empty', { staff })
          }
        />
      ) : (
        <ul aria-label={t('card.listLabel')} className="-my-3 divide-y divide-border">
          {apps.map((app) => (
            <li key={app.id} className="flex min-w-0 flex-col gap-1 py-3">
              <p className="text-sm font-medium wrap-anywhere text-foreground">
                <TextLink href={appPath(slug, app.id)}>{app.name}</TextLink>
              </p>
              <p className="text-sm text-muted-foreground">{summary(app)}</p>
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
