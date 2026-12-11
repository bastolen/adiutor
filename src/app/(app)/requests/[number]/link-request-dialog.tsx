/**
 * @file The staff's "Link a request" dialog on a request's page (decision
 * 0077): the number of another request to link to this one as related, with
 * or without the prefix. Only the staff see links. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { MAX_LINKS_PER_REQUEST, REQUEST_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { changeLinkAction } from './actions';

/**
 * A button that opens a dialog to link the request to another one. The link
 * shows on both requests, with an entry in each history, which only the
 * staff see.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.example - Another request's number as it's shown, e.g. "AD-12", for the hint.
 */
export default function LinkRequestDialog({
  request,
  example,
}: {
  request: number;
  example: string;
}) {
  const t = useTranslations('requests.links');
  return (
    <ActionDialog
      action={changeLinkAction}
      fields={{ request: String(request), link: 'yes' }}
      triggerLabel={t('add')}
      title={t('addTitle')}
      description={t('addDescription', { maximum: MAX_LINKS_PER_REQUEST })}
      confirmLabel={t('addConfirm')}
      tone="primary"
      allowedWhileSignedInAs
    >
      <TextField
        label={t('numberLabel')}
        name="other"
        maxLength={REQUEST_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}
