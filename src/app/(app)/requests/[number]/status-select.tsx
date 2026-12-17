/**
 * @file The staff's status select on a request's page, which saves when a
 * status is picked (`SaveOnPickSelect`). Its text comes from
 * `requests.controls`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import SaveOnPickSelect from '@/components/ui/save-on-pick-select';
import type { SelectOption } from '@/components/ui/select-field';

import { changeStatusAction } from './actions';

/**
 * A status select that saves when a status is picked, with the status the
 * page showed: the change is refused when a colleague changed it first. It
 * stays focusable while saving, and a refusal shows under it as well as in a
 * toast (`SaveOnPickSelect`).
 *
 * @param props - Select props.
 * @param props.request - The request's number.
 * @param props.status - Its saved status.
 * @param props.options - The statuses to choose from, named for the staff.
 */
export default function StatusSelect({
  request,
  status,
  options,
}: {
  request: number;
  status: string;
  options: readonly SelectOption[];
}) {
  const t = useTranslations('requests.controls');
  return (
    <SaveOnPickSelect
      action={changeStatusAction}
      fields={{ request: String(request), from: status }}
      name="status"
      saved={status}
      options={options}
      label={t('status')}
      savingLabel={t('saving')}
    />
  );
}
