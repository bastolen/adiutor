/**
 * @file The form that gives a company an SLA, on its SLA tab, for the staff
 * who edit companies. Its text comes from `slas.company`, which the page
 * passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import { useTransientActionState } from '@/components/ui/use-transient-state';

import { setCompanySlaAction } from './actions';

/** Props for {@link SlaChoiceForm}. */
interface SlaChoiceFormProps {
  /** The company's ID, which the form sends. */
  companyId: string;
  /** The company's SLA now, or `null` for none. */
  current: string | null;
  /** The SLAs it can be given, by name. */
  choices: readonly { id: string; name: string }[];
}

/**
 * A select with "No SLA" and every SLA the company can be given, and a save
 * button. Saving says so in a toast; errors stay in the form, as alert and
 * toast. The form isn't cleared after a save (`resetOnSuccess: false`), or
 * the select would jump back to the SLA from before the save.
 */
export default function SlaChoiceForm({ companyId, current, choices }: SlaChoiceFormProps) {
  const t = useTranslations('slas.company');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    setCompanySlaAction,
    null,
    { resetOnSuccess: false },
  );
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <ChangesFieldset>
        <ResultAlert result={result} />
        <input type="hidden" name="company" value={companyId} />
        <SelectField
          label={t('choose')}
          name="sla"
          options={[
            { value: 'none', label: t('noSla') },
            ...choices.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          defaultValue={current ?? 'none'}
          className="sm:max-w-sm"
          disabled={changesOff}
        />
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('save')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
