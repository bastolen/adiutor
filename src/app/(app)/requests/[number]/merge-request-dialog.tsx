/**
 * @file The staff's "Merge into another request" dialog on a request's page
 * (decision 0077): the number of the request this one repeats, with or
 * without the prefix. Merging cancels this request and points it to that one.
 * Its text comes from the `requests` namespace, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { REQUEST_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { mergeRequestAction } from './actions';

/**
 * A button that opens a dialog to merge the request, as a duplicate, into
 * the request it repeats: it's cancelled with a pointer to that one, keeps
 * its replies and files, and its people are subscribed to that one.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.example - Another request's number as it's shown, e.g. "AD-12", for the hint.
 */
export default function MergeRequestDialog({
  request,
  example,
}: {
  request: number;
  example: string;
}) {
  const t = useTranslations('requests.merge');
  return (
    <ActionDialog
      action={mergeRequestAction}
      fields={{ request: String(request) }}
      triggerLabel={t('open')}
      title={t('title')}
      description={t('description')}
      confirmLabel={t('confirm')}
      allowedWhileSignedInAs
    >
      <TextField
        label={t('numberLabel')}
        name="into"
        maxLength={REQUEST_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}
