/**
 * @file The guided setup's first step, served at `/setup` (public): the first
 * Admin's account. Until it exists, whoever reaches the site first can make
 * it. It only works on a fresh install (`isWebSetupOpen`); after that,
 * `/setup` takes a staff Admin to the step they're at (where Settings' "Setup
 * guide" button goes), and is a 404 for everyone else.
 */
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import notFoundMetadata from '@/lib/not-found-metadata';
import { nextSetupPath } from '@/lib/setup';
import appContext from '@/server/app-context';
import { getActor, getGlobalPermissions, getOptionalActor } from '@/server/authz';
import { isWebSetupOpen, readSetupGuide, setupProgressOf } from '@/server/setup';

import AccountForm from './account-form';
import OtherAddressNotice from './other-address-notice';
import SetupStepHeader from './setup-step-header';

/**
 * Metadata: "Set up Adiutor", in the request's language and without the
 * title template (the product's name is in it already). A one-time page,
 * kept out of search engines. Once the account exists the page is the 404
 * page for a stranger, so it gets the 404 page's title too.
 */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  if (!(await isWebSetupOpen(appContext.db))) {
    return notFoundMetadata();
  }
  const t = await getTranslations('setup');
  return {
    title: { absolute: t('title') },
    robots: { index: false, follow: false },
  };
}

/**
 * Shows the account form on a fresh install, sends a staff Admin to their
 * step once there's an account, and shows anyone else the 404 page.
 */
async function AccountStep() {
  await connection();
  if (!(await isWebSetupOpen(appContext.db))) {
    if (!(await getOptionalActor())) {
      notFound();
    }
    // Sends a session that hasn't had its second step to confirm first, whoever's it is. If only
    // the others got the 404 page, a stolen password would show whether it's a staff Admin's.
    const actor = await getActor({ allowMissingMfa: true });
    if (!getGlobalPermissions(actor).has('staff:manage')) {
      notFound();
    }
    redirect(nextSetupPath(setupProgressOf(actor, await readSetupGuide(appContext.db))));
  }
  return (
    <>
      <SetupStepHeader step="account" />
      <OtherAddressNotice origin={new URL(appContext.baseUrl).origin} />
      <AccountForm />
    </>
  );
}

/**
 * The first step's page. The form's text comes with it (`setup.account` and
 * `auth.fields`), and the warning about another address's.
 */
export default function SetupPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.account', 'setup.otherAddress', 'auth.fields']}>
        <AccountStep />
      </ClientMessages>
    </Suspense>
  );
}
