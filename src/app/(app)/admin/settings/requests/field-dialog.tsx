/**
 * @file The dialog that adds a custom field, or edits one, on the Requests
 * tab of Settings (decision 0078). Its text comes from
 * `admin.settings.requests.fields`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import CheckboxField from '@/components/ui/checkbox-field';
import RadioField from '@/components/ui/radio-field';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { FIELD_DESCRIPTION_MAX_LENGTH, FIELD_NAME_MAX_LENGTH } from '@/lib/input-rules';
import {
  FIELD_FILLERS,
  FIELD_KINDS,
  FIELD_PLACEMENTS,
  type FieldFiller,
  type FieldKind,
  type FieldPlacement,
  isFieldFiller,
  isFieldKind,
} from '@/lib/requests';

import { addFieldAction, updateFieldAction } from './actions';
import FieldOptionsEditor from './field-options-editor';

/** A field as the dialog edits it. */
export interface EditedField {
  /** Its key, which the form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** Its hint. */
  description: string;
  /** Its kind, fixed. */
  kind: FieldKind;
  /** Who fills it in, fixed. */
  filledBy: FieldFiller;
  /** Whether it's required when a request is raised. */
  required: boolean;
  /** Whether a choice takes several, fixed. */
  multiple: boolean;
  /** Where it shows. */
  placement: FieldPlacement;
  /** A choice field's options in their order, archived ones too. */
  options: readonly { key: string; name: string; archived: boolean }[];
}

/**
 * What a field is, fixed once it's added, as the edit dialog shows it: its
 * kind, who fills it in and, for a choice, whether it takes several.
 *
 * @param props - Component props.
 * @param props.field - The field.
 */
function FixedFacts({ field }: { field: EditedField }) {
  const t = useTranslations('admin.settings.requests.fields');
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{t('kindLabel')}</dt>
        <dd className="text-foreground">{t('kinds', { kind: field.kind })}</dd>
        <dt className="text-muted-foreground">{t('filledByLegend')}</dt>
        <dd className="text-foreground">{t('fillers', { filledBy: field.filledBy })}</dd>
        {field.kind === 'choice' && (
          <>
            <dt className="text-muted-foreground">{t('choicesLabel')}</dt>
            <dd className="text-foreground">
              {t('choices', { multiple: field.multiple ? 'yes' : 'no' })}
            </dd>
          </>
        )}
      </dl>
      <p className="text-xs text-muted-foreground">{t('fixedNote')}</p>
    </div>
  );
}

/**
 * The dialog's fields. A new field asks its kind and who fills it in, and
 * what's asked next follows them: "Required when raising" only for a field
 * the company fills in, and "Several choices" and the options only for a
 * choice. An existing field shows those facts instead, fixed.
 *
 * @param props - Component props.
 * @param props.field - The field to edit; without one, the fields of a new field.
 */
function FieldDialogFields({ field = undefined }: { field?: EditedField }) {
  const t = useTranslations('admin.settings.requests.fields');
  const [kind, setKind] = useState<FieldKind>(field?.kind ?? 'short_text');
  const [filledBy, setFilledBy] = useState<FieldFiller>(field?.filledBy ?? 'company');
  return (
    <>
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={FIELD_NAME_MAX_LENGTH}
        defaultValue={field?.name}
        autoComplete="off"
        required
      />
      <TextField
        label={t('descriptionLabel')}
        name="description"
        maxLength={FIELD_DESCRIPTION_MAX_LENGTH}
        defaultValue={field?.description}
        description={t('descriptionHint')}
        autoComplete="off"
      />
      {field ? (
        <FixedFacts field={field} />
      ) : (
        <>
          <SelectField
            label={t('kindLabel')}
            name="kind"
            options={FIELD_KINDS.map((value) => ({ value, label: t('kinds', { kind: value }) }))}
            value={kind}
            onValueChange={(value) => {
              if (isFieldKind(value)) {
                setKind(value);
              }
            }}
            description={t('fixedNote')}
          />
          <fieldset>
            <legend className="mb-3 text-sm font-medium text-foreground">
              {t('filledByLegend')}
            </legend>
            <div className="flex flex-col gap-3">
              {FIELD_FILLERS.map((value) => (
                <RadioField
                  key={value}
                  name="filledBy"
                  value={value}
                  label={t('fillers', { filledBy: value })}
                  description={t('fillerHints', { filledBy: value })}
                  checked={filledBy === value}
                  onChange={(event) => {
                    if (isFieldFiller(event.target.value)) {
                      setFilledBy(event.target.value);
                    }
                  }}
                />
              ))}
            </div>
          </fieldset>
        </>
      )}
      {filledBy === 'company' && (
        <CheckboxField
          name="required"
          value="yes"
          label={t('requiredLabel')}
          description={t('requiredHint')}
          defaultChecked={field?.required ?? false}
        />
      )}
      {!field && kind === 'choice' && (
        <CheckboxField
          name="multiple"
          value="yes"
          label={t('multipleLabel')}
          description={t('multipleHint')}
        />
      )}
      {kind === 'choice' && <FieldOptionsEditor options={field?.options ?? []} />}
      <fieldset>
        <legend className="mb-3 text-sm font-medium text-foreground">{t('placementLegend')}</legend>
        <div className="flex flex-col gap-3">
          {FIELD_PLACEMENTS.map((value) => (
            <RadioField
              key={value}
              name="placement"
              value={value}
              label={t('placements', { placement: value })}
              description={t('placementHints', { placement: value })}
              defaultChecked={(field?.placement ?? 'details') === value}
            />
          ))}
        </div>
      </fieldset>
    </>
  );
}

/**
 * A button that opens a dialog with a field's name, hint, kind, who fills it
 * in, whether it's required, a choice's options and where it shows: "Add
 * field" for a new one (a short text the company fills in, shown in
 * Details, to begin with), or "Edit" (named with the field for screen
 * readers) for one that's there. A success is a toast; a refusal (a name
 * another field has) stays in the dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.field - The field to edit; without one, the dialog adds a field.
 */
export default function FieldDialog({ field = undefined }: { field?: EditedField }) {
  const t = useTranslations('admin.settings.requests.fields');
  if (!field) {
    return (
      <ActionDialog
        action={addFieldAction}
        triggerLabel={t('add')}
        title={t('addTitle')}
        description={t('addDescription')}
        confirmLabel={t('addConfirm')}
        tone="primary"
        size="wide"
      >
        <FieldDialogFields />
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      action={updateFieldAction}
      fields={{ field: field.key }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { name: field.name })}
      title={t('editTitle', { name: field.name })}
      description={t('editDescription')}
      confirmLabel={t('save')}
      tone="primary"
      size="wide"
    >
      <FieldDialogFields field={field} />
    </ActionDialog>
  );
}
