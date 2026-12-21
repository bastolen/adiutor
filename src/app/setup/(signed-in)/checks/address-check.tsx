/**
 * @file The parts of the server check that depend on the address the page
 * was opened at, which only the browser knows: the Address row, and the
 * banner that counts what needs attention.
 */
'use client';

import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useStaffName } from '@/components/brand/staff-name';
import Banner from '@/components/ui/banner';
import CheckRow from '@/components/ui/check-row';
import GuideLink from '@/components/ui/guide-link';
import type { CheckStatus, ServerChecks } from '@/lib/setup';

import useOtherAddress from '../../use-other-address';

/** Props for {@link ChecksBanner}. */
interface ChecksBannerProps {
  /** The address the server is set to. */
  origin: string;
  /** How each part is, as far as the server can tell. */
  statuses: Record<string, CheckStatus>;
  /** Whether the background jobs of a new server haven't started yet, which can't wait as the rest can. */
  jobsWaiting: boolean;
}

/**
 * How many things need attention, or that everything's fine. An address that
 * already needs attention counts once, also when the page was opened at
 * another one.
 */
export function ChecksBanner({ origin, statuses, jobsWaiting }: ChecksBannerProps) {
  const t = useTranslations('setup.checks.banner');
  const isElsewhere = useOtherAddress(origin) !== null;
  const { address, ...others } = statuses;
  const all = [isElsewhere ? 'attention' : address, ...Object.values(others)];
  const count = all.filter((status) => status === 'attention').length;
  if (count > 0) {
    return (
      <Banner
        label={t('label')}
        icon={TriangleAlert}
        tone="warning"
        title={t('attention', { count })}
        description={t('attentionDescription', { count })}
      />
    );
  }
  let description = all.includes('notSetUp') ? t('notSetUpDescription') : t('fineDescription');
  if (jobsWaiting) {
    description = t('waitingDescription');
  }
  return (
    <Banner
      label={t('label')}
      icon={CircleCheck}
      tone="success"
      title={t('fine')}
      description={description}
    />
  );
}

/** Props for {@link AddressRow}. */
interface AddressRowProps {
  /** The server's address and how it is. */
  address: ServerChecks['address'];
  /** How that stands, unless the page was opened at another one. */
  status: CheckStatus;
}

/** The server's address, and whether this page was opened there. */
export function AddressRow({ address: { state, origin }, status }: AddressRowProps) {
  const t = useTranslations('setup.checks');
  const staff = useStaffName();
  const opened = useOtherAddress(origin);
  const shown = opened === null ? status : 'attention';
  return (
    <CheckRow
      name={t('address.name')}
      status={shown}
      statusLabel={t(`status.${shown}`)}
      note={
        <>
          {opened === null
            ? t(`address.${state}`, { origin, staff })
            : t('address.other', { opened, origin })}{' '}
          <GuideLink path="/self-hosting/reverse-proxy/" />
        </>
      }
    />
  );
}
