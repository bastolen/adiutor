/**
 * @file The dashboard's "Finish setting up" (decision 0097): the steps of the
 * guided setup that are left, with the way back into it. The dashboard
 * renders it only for a staff Admin while steps are left, the setup isn't
 * finished and they haven't dismissed it.
 */
'use client';

import { ListChecks } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { useStaffName } from '@/components/brand/staff-name';
import Alert from '@/components/ui/alert';
import Banner from '@/components/ui/banner';
import Button from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useTransientState } from '@/components/ui/use-transient-state';
import { formatList } from '@/lib/format';
import type { SetupStepKey } from '@/lib/setup';

import { dismissSetupNoticeAction } from './actions';

/**
 * A calm banner that names the steps left, with "Continue setup" and a
 * dismiss button. Dismiss hides it at once and saves that with the account,
 * and a toast says where the setup guide stays; if that fails, the banner
 * comes back with the reason, inline and as a toast. Its text comes from
 * `dashboard.setupNotice` and the steps' names from `setup.steps`.
 *
 * @param props - Component props.
 * @param props.left - The steps left, in order; at least one.
 * @param props.href - The step to go on with (`nextSetupPath`).
 * @returns The banner, or nothing once dismissed.
 */
export default function SetupNotice({
  left,
  href,
}: {
  left: readonly SetupStepKey[];
  href: string;
}) {
  const t = useTranslations('dashboard.setupNotice');
  const tSteps = useTranslations('setup.steps');
  const locale = useLocale();
  const staff = useStaffName();
  const toast = useToast();
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useTransientState<string | null>(null);
  const [, startTransition] = useTransition();
  if (dismissed) {
    return null;
  }

  /** Hides the banner, and brings it back with the reason if saving fails. */
  const dismiss = () => {
    setDismissed(true);
    setError(null);
    startTransition(async () => {
      let failure: string | null = null;
      try {
        const result = await dismissSetupNoticeAction();
        if (!result.ok) {
          failure = result.message;
        }
      } catch {
        failure = t('dismissFailed');
      }
      if (failure) {
        setDismissed(false);
        setError(failure);
      } else {
        toast?.(t('dismissed'));
      }
    });
  };

  return (
    <>
      <Banner
        label={t('label')}
        icon={ListChecks}
        tone="success"
        title={t('title', { staff })}
        description={t('description', {
          count: left.length,
          steps: formatList(
            left.map((key) => tSteps(`${key}.name`)),
            locale,
          ),
        })}
        actions={
          <Button asChild size="sm">
            <Link href={href}>{t('continue')}</Link>
          </Button>
        }
        onDismiss={dismiss}
      />
      {error && (
        <Alert tone="error" alsoToast>
          {error}
        </Alert>
      )}
    </>
  );
}
