/**
 * @file Layout of the consent page an app sends a person to (decision
 * 0086): the public layout (form column and brand panel), with the page's
 * title. The page itself is signed in: the proxy sends a signed-out person
 * to sign in first, and back. It's never indexed, and its address (the app's
 * `state` and challenge) is never sent on as a referrer.
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import AuthLayout from '@/components/layout/auth-layout';
import secretLinkMetadata from '@/lib/secret-link-metadata';

/**
 * Metadata: "Connect an app", in the request's language.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.appConsent');
  return { ...secretLinkMetadata, title: t('title') };
}

/**
 * Shows the page in the public layout.
 */
export default function Layout({ children }: LayoutProps<'/oauth/authorize'>) {
  return <AuthLayout>{children}</AuthLayout>;
}
