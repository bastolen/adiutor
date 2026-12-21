/**
 * @file The guided setup's third step, served at `/setup/basics`: the name
 * users see, the languages, the time zone and the time format, saved in one
 * go. The same settings as on the General tab of Settings, so it can be
 * opened again later. While it's left, every page of the app sends a staff
 * Admin here (`getActor`).
 */
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import { timeZoneOptions } from '@/lib/i18n/time-zones';
import { isBasicsMissing } from '@/lib/setup';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getStaffSettings } from '@/server/people/staff';
import { readSetupGuide } from '@/server/setup';

import SetupStepHeader from '../../setup-step-header';
import BasicsForm from './basics-form';

/**
 * Page metadata: "Basics · Setup" for a staff Admin, the 404 page's title
 * for everyone else.
 */
// i18n-check t('setup.steps.basics.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.basics.pageTitle',
  undefined,
  { allowMissingBasics: true },
);

/**
 * Loads the settings as they are and shows the form. The first time, the
 * time zone is the one the account was made in, which came from the Admin's
 * browser, and the form says so.
 */
async function BasicsStep() {
  const actor = await requireGlobalPermission('staff:manage', { allowMissingBasics: true });
  const [settings, guide] = await Promise.all([
    getStaffSettings(appContext, actor),
    readSetupGuide(appContext.db),
  ]);
  return (
    <>
      <SetupStepHeader step="basics" />
      <BasicsForm
        name={settings.name}
        defaultLocale={settings.defaultLocale}
        offered={settings.offeredLocales}
        timeZone={settings.defaultTimeZone}
        timeZones={timeZoneOptions(new Date(), settings.defaultTimeZone)}
        timeZoneFromBrowser={isBasicsMissing(guide) && settings.defaultTimeZone === actor.timeZone}
        timeFormat={settings.defaultTimeFormat}
      />
    </>
  );
}

/**
 * The third step's page. The form's text comes with it: its own, and the
 * languages' and time format's from Settings, whose fields it shares.
 */
export default function SetupBasicsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages
        namespaces={[
          'setup.basics',
          'setup.actions',
          'admin.settings.general.languages',
          'admin.settings.general.timeFormat',
        ]}
      >
        <BasicsStep />
      </ClientMessages>
    </Suspense>
  );
}
