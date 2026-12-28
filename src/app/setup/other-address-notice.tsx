/**
 * @file The warning on the setup's steps that set up a way to sign in, when
 * the page was opened at another address than the server's: a passkey made
 * there, or an app registered at GitHub, Google or Microsoft, wouldn't work.
 */
'use client';

import { TriangleAlert } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import Banner from '@/components/ui/banner';
import Button from '@/components/ui/button';
import GuideLink from '@/components/ui/guide-link';

import useOtherAddress from './use-other-address';

/**
 * Names both addresses, with a button that opens the step at the server's;
 * nothing when the page is there already. Text from `setup.otherAddress`.
 *
 * @param props - Component props.
 * @param props.origin - The address the server is set to.
 */
export default function OtherAddressNotice({ origin }: { origin: string }) {
  const t = useTranslations('setup.otherAddress');
  const pathname = usePathname();
  const opened = useOtherAddress(origin);
  if (opened === null) {
    return null;
  }
  return (
    <Banner
      label={t('title')}
      icon={TriangleAlert}
      tone="warning"
      title={t('title')}
      description={
        <span className="wrap-anywhere">
          {t('description', { opened, origin })} <GuideLink path="/self-hosting/reverse-proxy/" />
        </span>
      }
      actions={
        <Button asChild variant="secondary" size="sm">
          {/* Another address, so never a `Link`, which stays on this one. */}
          <a href={`${origin}${pathname}`} className="max-w-full wrap-anywhere">
            {t('action', { origin })}
          </a>
        </Button>
      }
    />
  );
}
