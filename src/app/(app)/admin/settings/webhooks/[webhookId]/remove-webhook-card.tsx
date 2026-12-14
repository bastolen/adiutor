/**
 * @file The red card at the end of a webhook's page, which removes it. Its
 * text comes from `admin.settings.webhooks`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';

import { removeWebhookAction } from '../actions';

/**
 * Removing the webhook: it asks first, then goes back to the list.
 *
 * @param props - Component props.
 * @param props.webhook - The webhook.
 * @param props.webhook.id - Its ID.
 * @param props.webhook.name - Its name, for the question.
 */
export default function RemoveWebhookCard({ webhook }: { webhook: { id: string; name: string } }) {
  const t = useTranslations('admin.settings.webhooks');
  return (
    <Card title={t('page.dangerTitle')} tone="danger" description={t('remove.description')}>
      <div>
        <RowAction
          action={removeWebhookAction}
          fields={{ webhook: webhook.id }}
          label={t('remove.button')}
          variant="danger"
          confirm={{
            title: t('remove.title', { name: webhook.name }),
            description: t('remove.description'),
            confirmLabel: t('remove.confirm'),
          }}
        />
      </div>
    </Card>
  );
}
