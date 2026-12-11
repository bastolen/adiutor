/**
 * @file The page the link in the email about a held mail ends on, served at
 * `/mail/<token>` (public, decision 0075): the mail someone sent to the
 * support address, as the request it would be raised as, with the button
 * that raises it; what it was raised as; or why it can't be raised. Opening
 * it changes nothing: anyone can write any `From` line, so only the button
 * raises the mail, as the person whose account's own address got the link.
 */
import { Suspense } from 'react';

import { FormSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';

import HeldMailStep from './held-mail-step';

/**
 * The held mail's page. It reads the mail from its link's address, so it
 * renders at request time behind a Suspense boundary, with its form's text
 * (`requests.heldMail`).
 */
export default function HeldMailPage({ params }: PageProps<'/mail/[token]'>) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <ClientMessages namespaces={['requests.heldMail']}>
        <HeldMailStep params={params} />
      </ClientMessages>
    </Suspense>
  );
}
