/**
 * @file The red card at the end of an app's page, which removes it and so
 * disconnects everyone who connected it. Its text comes from
 * `apps`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';

import { removeAppAction } from './actions';

/**
 * Removing the app: it asks first, then goes back to the list.
 *
 * @param props - Component props.
 * @param props.app - The app.
 * @param props.app.id - Its ID.
 * @param props.app.name - Its name, for the question.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 */
export default function RemoveAppCard({
  app,
  company,
}: {
  app: { id: string; name: string };
  company: string | null;
}) {
  const t = useTranslations('apps');
  return (
    <Card title={t('page.dangerTitle')} tone="danger" description={t('remove.description')}>
      <div>
        <RowAction
          action={removeAppAction}
          fields={{ company: company ?? '', app: app.id }}
          label={t('remove.button')}
          variant="danger"
          confirm={{
            title: t('remove.title', { name: app.name }),
            description: t('remove.description'),
            confirmLabel: t('remove.confirm'),
          }}
        />
      </div>
    </Card>
  );
}
