/**
 * @file Form to choose the type requests raised by email get (decision
 * 0075). Its text comes from `admin.settings.requests.emailRequests`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import SelectField, { type SelectOption } from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import { useTransientActionState } from '@/components/ui/use-transient-state';

import { saveEmailRequestTypeAction } from './actions';

/** Props for {@link EmailRequestTypeForm}. */
interface EmailRequestTypeFormProps {
  /** The key of the type requests raised by email get now; `null` only when no type is active. */
  type: string | null;
  /** The types that can be chosen: the ones that aren't archived, in their order. */
  types: readonly SelectOption[];
}

/**
 * A select of the active request types with a save button. Saving says so
 * in a toast; errors stay in the form, as alert and toast.
 *
 * The form isn't cleared after a save (`resetOnSuccess: false`): it edits a
 * saved setting, and clearing would put the select back on what the page
 * showed when it loaded, not what was just saved.
 *
 * @param props - Component props.
 * @param props.type - The key of the type chosen now.
 * @param props.types - The types that can be chosen.
 */
export default function EmailRequestTypeForm({ type, types }: EmailRequestTypeFormProps) {
  const t = useTranslations('admin.settings.requests.emailRequests');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    saveEmailRequestTypeAction,
    null,
    { resetOnSuccess: false },
  );

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <ChangesFieldset>
        <ResultAlert result={result} />
        <div className="sm:max-w-xs">
          <SelectField
            label={t('label')}
            name="type"
            options={types}
            defaultValue={type ?? undefined}
            disabled={changesOff}
          />
        </div>
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('save')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
