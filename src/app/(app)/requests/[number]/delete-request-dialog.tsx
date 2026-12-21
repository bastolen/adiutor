/**
 * @file A staff Admin's "Delete request" dialog on a request's page
 * (decision 0099): what goes for good and what stays, and the request's
 * number to type before it does. Its text comes from `requests.deletion`,
 * which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { REQUEST_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { deleteRequestAction } from './actions';

/**
 * A button that opens a dialog to delete the request for good. It sends a
 * staff Admin who hasn't lately to confirm it's them first, before anything
 * is typed. Afterwards the requests list loads afresh, since this page is
 * gone: a navigation within the app would keep it, with the deleted texts, in
 * the browser. Only in this tab, as another may hold something half written.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.reference - The number as it's shown, e.g. "AD-12", which they type to confirm.
 * @param props.hasTime - Whether time is logged on it, to say that it stays in the totals.
 * @param props.hasTasks - Whether tasks are linked to it, to say that one made from it keeps its text.
 */
export default function DeleteRequestDialog({
  request,
  reference,
  hasTime,
  hasTasks,
}: {
  request: number;
  reference: string;
  hasTime: boolean;
  hasTasks: boolean;
}) {
  const t = useTranslations('requests.deletion');
  return (
    <ActionDialog
      action={deleteRequestAction}
      fields={{ request: String(request) }}
      triggerLabel={t('open')}
      triggerVariant="danger-subtle"
      title={t('title', { reference })}
      description={t('description')}
      confirmLabel={t('confirm')}
      confirmFirst
      loadOnSuccess="/requests"
      loadEveryTab={false}
    >
      {hasTime && <p className="text-sm text-muted-foreground">{t('timeStays')}</p>}
      {hasTasks && <p className="text-sm text-muted-foreground">{t('tasksStay')}</p>}
      <TextField
        label={t('numberLabel')}
        name="confirmNumber"
        maxLength={REQUEST_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { reference })}
        autoComplete="off"
        spellCheck={false}
        required
      />
    </ActionDialog>
  );
}
