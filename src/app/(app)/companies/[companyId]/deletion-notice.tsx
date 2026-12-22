/**
 * @file The notice under a company's header while its deletion is planned
 * (decision 0104): when it goes and what goes with it, that it can't be
 * reactivated meanwhile, and for staff Admins "Cancel the deletion". Only the
 * staff who may deactivate a company get it: `readCompanyDeletion` tells
 * nobody else.
 */
import { getTranslations } from 'next-intl/server';

import Alert from '@/components/ui/alert';
import RowAction from '@/components/ui/row-action';
import getReaderTimes from '@/lib/i18n/request-times';

import { cancelDeletionAction } from './settings/actions';

/**
 * The notice. Its text comes from `companies.deletion`.
 *
 * @param props - Component props.
 * @param props.company - The company's ID.
 * @param props.dueAt - When it may be deleted.
 * @param props.deleteAccounts - Whether the accounts of the people who are only there go too.
 * @param props.mayCancel - Whether the reader may cancel it.
 */
export default async function DeletionNotice({
  company,
  dueAt,
  deleteAccounts,
  mayCancel,
}: {
  company: string;
  dueAt: Date;
  deleteAccounts: boolean;
  mayCancel: boolean;
}) {
  const [t, times] = await Promise.all([getTranslations('companies.deletion'), getReaderTimes()]);
  return (
    <Alert tone="warning">
      <div className="flex flex-col items-start gap-3">
        <p>
          {t('message', { date: times.dateTime(dueAt), accounts: deleteAccounts ? 'yes' : 'no' })}
        </p>
        <p>{t('reactivate')}</p>
        {mayCancel ? (
          <RowAction
            action={cancelDeletionAction}
            fields={{ company }}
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
