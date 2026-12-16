/**
 * @file What an app's dialogs show once it's added or its secret is renewed:
 * the client ID and, for an app that keeps one, its client secret, once. Its
 * text comes from `admin.settings.apps`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import CopyButton from '@/components/ui/copy-button';
import ShownOnce from '@/components/ui/shown-once';

/** Props for {@link AppSecret}. */
interface AppSecretProps {
  /** What was done, announced when the secret appears, e.g. "App added." */
  done: string;
  /** The app's client ID, to show beside the secret; left out when the secret is renewed. */
  clientId?: string;
  /** The secret, or `null` for an app on a device, which has none. */
  secret: string | null;
  /** Closes it: the secret is never shown again. */
  onClose: () => void;
}

/**
 * The client ID with a button that copies it.
 *
 * @param props - Component props.
 * @param props.clientId - The ID.
 */
function ClientId({ clientId }: { clientId: string }) {
  const t = useTranslations('admin.settings.apps.created');
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium text-foreground">{t('clientIdLabel')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="rounded-md bg-muted px-2 py-1 font-mono text-sm break-all text-foreground">
          {clientId}
        </code>
        <CopyButton value={clientId} label={t('copyClientId')} size="sm" />
      </div>
    </div>
  );
}

/**
 * Says what was done, shows the client ID (when given) and, when there is a
 * secret, the secret once with a button that copies it (`ShownOnce`). An app
 * on a device has no secret, so it only gets its ID and Done.
 */
export default function AppSecret({ done, clientId = undefined, secret, onClose }: AppSecretProps) {
  const t = useTranslations('admin.settings.apps');
  const tActions = useTranslations('common.actions');
  if (secret === null) {
    return (
      <div className="flex flex-col gap-5">
        <p role="status" className="text-sm text-foreground">
          {done} {t('created.publicTitle')} {t('created.publicDescription')}
        </p>
        {clientId && <ClientId clientId={clientId} />}
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            {tActions('done')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {clientId && <ClientId clientId={clientId} />}
      <ShownOnce
        made={
          <>
            {done} {t('secret.title')}
          </>
        }
        description={t('secret.description')}
        label={t('secret.label')}
        value={secret}
        copyLabel={t('secret.copy')}
        onClose={onClose}
      />
    </div>
  );
}
