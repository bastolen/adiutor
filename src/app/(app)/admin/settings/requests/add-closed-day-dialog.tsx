/**
 * @file The dialog that adds a closed day for SLAs, on the Requests tab of
 * Settings. Its text comes from `admin.settings.requests.closedDays`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { SLA_CLOSED_DAY_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addClosedDayAction } from './actions';

/**
 * "Add closed day": a dialog with the day (a date field) and what it is. A
 * success is a toast; a refusal (a day that's closed already) stays in the
 * dialog, with what was typed.
 */
export default function AddClosedDayDialog() {
  const t = useTranslations('admin.settings.requests.closedDays');
  return (
    <ActionDialog
      action={addClosedDayAction}
      triggerLabel={t('add')}
      title={t('addTitle')}
      description={t('addDescription')}
      confirmLabel={t('addConfirm')}
      tone="primary"
    >
      <TextField label={t('dateLabel')} name="day" type="date" required />
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={SLA_CLOSED_DAY_NAME_MAX_LENGTH}
        description={t('nameHint')}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}
