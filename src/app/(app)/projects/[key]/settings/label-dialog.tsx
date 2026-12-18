/**
 * @file The dialog that adds a label, or edits one, on a project's Settings
 * tab (decision 0088). Its text comes from `projects.settings.labels`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { LABEL_NAME_MAX_LENGTH } from '@/lib/input-rules';
import { DEFAULT_LABEL_TONE, LABEL_TONES, type LabelTone } from '@/lib/projects';

import { addLabelAction, changeLabelAction } from './label-actions';

/** A label as the dialog edits it. */
export interface EditedLabel {
  /** Its key, which the form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** Its tone. */
  tone: LabelTone;
}

/**
 * A button that opens a dialog with a label's name and tone (a select, the
 * tones named in words): "Add label" for a new one (grey to begin with), or
 * "Edit" (named with the label for screen readers) for one that's there. A
 * success is a toast; a refusal (a name another label has) stays in the
 * dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.project - The project's key and name.
 * @param props.project.key - The project's key.
 * @param props.project.name - The project's name.
 * @param props.label - The label to edit; without one, the dialog adds a label.
 */
export default function LabelDialog({
  project,
  label = undefined,
}: {
  project: { key: string; name: string };
  label?: EditedLabel;
}) {
  const t = useTranslations('projects.settings.labels');
  // i18n-check t('tones.grey')
  // i18n-check t('tones.blue')
  // i18n-check t('tones.green')
  // i18n-check t('tones.yellow')
  // i18n-check t('tones.red')
  // i18n-check t('tones.purple')
  const fields = (
    <>
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={LABEL_NAME_MAX_LENGTH}
        defaultValue={label?.name}
        autoComplete="off"
        required
      />
      <SelectField
        label={t('toneLabel')}
        name="tone"
        options={LABEL_TONES.map((tone) => ({ value: tone, label: t(`tones.${tone}`) }))}
        defaultValue={label?.tone ?? DEFAULT_LABEL_TONE}
      />
    </>
  );

  if (!label) {
    return (
      <ActionDialog
        action={addLabelAction}
        fields={{ project: project.key }}
        triggerLabel={t('add')}
        title={t('addTitle', { project: project.name })}
        description={t('addDescription')}
        confirmLabel={t('addConfirm')}
        tone="primary"
      >
        {fields}
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      action={changeLabelAction}
      fields={{ project: project.key, label: label.key }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { name: label.name })}
      title={t('editTitle', { name: label.name })}
      description={t('editDescription')}
      confirmLabel={t('save')}
      tone="primary"
    >
      {fields}
    </ActionDialog>
  );
}
