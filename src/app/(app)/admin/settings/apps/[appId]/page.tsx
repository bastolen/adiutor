/**
 * @file An app's page, served at `/admin/settings/apps/[appId]`, with the
 * Integrations tab of Settings current (its apps card lists them): its
 * details as rows and the card that removes it. Staff Admins only
 * (`staff:manage`); an app that isn't there is the 404 page.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextLink from '@/components/ui/text-link';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { getApp } from '@/server/oauth';
import { globalPermissionMetadata } from '@/server/page-metadata';

import AppDetailsCard from '../../../../_apps/app-details-card';
import { appCardPath, appPath } from '../../../../_apps/paths';
import RemoveAppCard from '../../../../_apps/remove-app-card';

/**
 * Page metadata: "App · Settings · Adiutor" for those who may see the page
 * (`staff:manage`), and the 404 page's title for everyone else. The title
 * never names the app, as a browser's history is read by others.
 */
// i18n-check t('apps.page.title')
export const generateMetadata = globalPermissionMetadata('staff:manage', 'apps.page.title');

/**
 * Loads and shows the app. Editing it and renewing its secret need a recent
 * second step, which its controls ask for first, coming back to the page.
 *
 * @param props - Component props.
 * @param props.params - Route parameters.
 */
async function AppSettings({ params }: { params: Promise<{ appId: string }> }) {
  const t = await getTranslations('apps.page');
  const actor = await requireGlobalPermission('staff:manage');
  const { appId } = await params;
  const app = await getApp(appContext, actor, appId).catch((error: unknown) => {
    if (error instanceof ServiceError && error.code === 'not_found') {
      notFound();
    }
    throw error;
  });
  return (
    <ClientMessages namespaces={['apps']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={appPath(null, app.id)}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <TextLink href={appCardPath(null)} className="self-start text-sm">
          {t('back')}
        </TextLink>
        <AppDetailsCard app={app} company={null} />
        <RemoveAppCard app={{ id: app.id, name: app.name }} company={null} />
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * An app's page.
 */
export default function AppPage({ params }: PageProps<'/admin/settings/apps/[appId]'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <AppSettings params={params} />
    </Suspense>
  );
}
