/**
 * @file The page the link in the email about a held mail ends on, served at
 * `/mail/<token>` (public, decision 0075): the mail someone sent to the
 * support address, as the request it would be raised as (or the reply it
 * would add to the request its subject named), with the button that raises
 * or adds it; what it became; or why it can't. Opening it changes nothing:
 * anyone can write any `From` line, so only the button raises or adds the
 * mail, as the person whose account's own address got the link.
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
