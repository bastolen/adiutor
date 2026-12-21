/**
 * @file The notice under an archived project's header while its deletion is
 * planned (decision 0100): when it goes, and for staff Admins "Cancel the
 * deletion". Only the staff who manage projects get it: `getProject` tells
 * nobody else.
 */
import { getTranslations } from 'next-intl/server';

import Alert from '@/components/ui/alert';
import RowAction from '@/components/ui/row-action';
import getReaderTimes from '@/lib/i18n/request-times';

import { cancelDeletionAction } from './settings/actions';

/**
 * The notice. Its text comes from `projects.deletion`.
 *
 * @param props - Component props.
 * @param props.project - The project's key.
 * @param props.dueAt - When it may be deleted.
 * @param props.mayCancel - Whether the reader may cancel it.
 */
export default async function DeletionNotice({
  project,
  dueAt,
  mayCancel,
}: {
  project: string;
  dueAt: Date;
  mayCancel: boolean;
}) {
  const [t, times] = await Promise.all([getTranslations('projects.deletion'), getReaderTimes()]);
  return (
    <Alert tone="warning">
      <div className="flex flex-col items-start gap-3">
        <p>{t('message', { date: times.dateTime(dueAt) })}</p>
        {mayCancel ? (
          <RowAction
            action={cancelDeletionAction}
            fields={{ project }}
            label={t('cancel')}
            variant="secondary"
          />
        ) : (
          <p>{t('hint')}</p>
        )}
      </div>
    </Alert>
  );
}
