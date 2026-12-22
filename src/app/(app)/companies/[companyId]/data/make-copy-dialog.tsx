/**
 * @file The "Make a copy" button of a company's Data tab for someone who may
 * make both kinds of copy (`company:copy-staff`, decision 0103): a dialog that
 * asks whether the copy is for the company or for the staff. A kind that's
 * being made can't be chosen. Its texts are the `companies.data` messages the
 * page sends with `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import RadioField from '@/components/ui/radio-field';
import { COMPANY_COPY_KINDS, type CompanyCopyKind } from '@/lib/company-copy';

import makeCopyAction from './actions';

/**
 * Props for {@link MakeCopyDialog}.
 */
interface MakeCopyDialogProps {
  /** The company: its URL name and name. */
  company: { slug: string; name: string };
  /** The kinds of which a copy is being made now. */
  making: CompanyCopyKind[];
  /** ID of the text that says why the button is off, when every kind is being made. */
  describedBy?: string;
}

/**
 * The "Make a copy" button with its choice of kind. The company's copy is
 * chosen to start with, unless one is being made. The button is off only while
 * every kind is being made, and stays focusable then.
 */
export default function MakeCopyDialog({
  company,
  making,
  describedBy = undefined,
}: MakeCopyDialogProps) {
  const t = useTranslations('companies.data');
  const first = COMPANY_COPY_KINDS.find((kind) => !making.includes(kind));

  return (
    <ActionDialog
      action={makeCopyAction}
      fields={{ company: company.slug }}
      triggerLabel={t('make')}
      triggerVariant="primary"
      title={t('dialog.title', { company: company.name })}
      description={t('dialog.description')}
      confirmLabel={t('make')}
      tone="primary"
      disabled={first === undefined}
      focusableWhenDisabled
      describedBy={describedBy}
      confirmFirst
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('dialog.kind')}</legend>
        {COMPANY_COPY_KINDS.map((kind) => (
          <RadioField
            key={kind}
            name="kind"
            value={kind}
            label={t(`kind.${kind}.label`)}
            description={
              making.includes(kind) ? t('dialog.beingMade') : t(`kind.${kind}.description`)
            }
            disabled={making.includes(kind)}
            defaultChecked={kind === first}
          />
        ))}
      </fieldset>
    </ActionDialog>
  );
}
