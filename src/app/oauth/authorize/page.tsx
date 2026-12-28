/**
 * @file The consent page, served at `/oauth/authorize` (decision 0086): an
 * app that a staff Admin or a company's Admin registered sends a person here to ask for their account.
 * The page shows the app, what it may do and where the person goes back to,
 * lets them choose how long it stays connected, and allows it or not. A
 * request the page can't answer shows why, without sending anyone anywhere;
 * a fault the app made goes back to the app (`checkAuthorizeRequest`).
 */
import { Suspense } from 'react';

import { FormSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';

import ConsentStep from './consent-step';

/**
 * The consent page. It reads the request from its address and the signed-in
 * person, so it renders at request time behind a Suspense boundary, with its
 * form's text (`auth.appConsent`).
 */
export default function ConsentPage({ searchParams }: PageProps<'/oauth/authorize'>) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <ClientMessages namespaces={['auth.appConsent']}>
        <ConsentStep searchParams={searchParams} />
      </ClientMessages>
    </Suspense>
  );
}
