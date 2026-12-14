/**
 * @file A webhook's signing secret, shown once: after the webhook is added,
 * and after its secret is renewed. Its text comes from
 * `admin.settings.webhooks.secret`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ShownOnce from '@/components/ui/shown-once';

/** Props for {@link WebhookSecret}. */
interface WebhookSecretProps {
  /** What was done, announced when the secret appears, e.g. "Webhook added." */
  done: string;
  /** The secret. */
  secret: string;
  /** Closes it: the secret is never shown again. */
  onClose: () => void;
}

/**
 * Says what was done and that the secret won't be shown again, with the
 * secret and a button that copies it (`ShownOnce`).
 */
export default function WebhookSecret({ done, secret, onClose }: WebhookSecretProps) {
  const t = useTranslations('admin.settings.webhooks.secret');
  return (
    <ShownOnce
      made={
        <>
          {done} {t('title')}
        </>
      }
      description={t('description')}
      label={t('label')}
      value={secret}
      copyLabel={t('copy')}
      onClose={onClose}
    />
  );
}
