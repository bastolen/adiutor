/**
 * @file The dialog that adds a tag, or edits one, on the Requests tab of
 * Settings (decision 0073). Its text comes from
 * `admin.settings.requests.tags`, which the page passes through `ClientMessages`.
 */
'use client';

import { Tag } from 'lucide-react';
import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import { tagToneClassName } from '@/components/ui/badge';
import RadioField from '@/components/ui/radio-field';
import TextField from '@/components/ui/text-field';
import cn from '@/lib/cn';
import { TAG_NAME_MAX_LENGTH } from '@/lib/input-rules';
import { DEFAULT_TAG_TONE, TAG_TONES, type TagTone } from '@/lib/requests';

import { addTagAction, updateTagAction } from './actions';

/** A tag as the dialog edits it. */
interface EditedTag {
  /** Its key, which the form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** Its tone. */
  tone: TagTone;
}

/**
 * A sample of a tone in front of its radio button: a tag's icon on the
 * tone's fill, in its text colour, so the choice shows what it looks like.
 * The label next to it names the tone, so the sample is decorative.
 *
 * @param props - Component props.
 * @param props.tone - The tone.
 */
function ToneSample({ tone }: { tone: TagTone }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-md border',
        tagToneClassName(tone),
      )}
    >
      <Tag className="size-3.5" />
    </span>
  );
}

/**
 * A button that opens a dialog with a tag's name and tone: "Add tag" for a
 * new one (grey to begin with), or "Edit" (named with the tag for screen
 * readers) for one that's there. The tones are radio buttons, each with a
 * sample of how a tag looks in it. A success is a toast; a refusal (a name
 * another tag has) stays in the dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.tag - The tag to edit; without one, the dialog adds a tag.
 */
export default function TagDialog({ tag = undefined }: { tag?: EditedTag }) {
  const t = useTranslations('admin.settings.requests.tags');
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
        maxLength={TAG_NAME_MAX_LENGTH}
        defaultValue={tag?.name}
        autoComplete="off"
        required
      />
      <fieldset>
        <legend className="mb-3 text-sm font-medium text-foreground">{t('toneLegend')}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {TAG_TONES.map((tone) => (
            <RadioField
              key={tone}
              name="tone"
              value={tone}
              label={t(`tones.${tone}`)}
              leading={<ToneSample tone={tone} />}
              defaultChecked={(tag?.tone ?? DEFAULT_TAG_TONE) === tone}
            />
          ))}
        </div>
      </fieldset>
    </>
  );

  if (!tag) {
    return (
      <ActionDialog
        action={addTagAction}
        triggerLabel={t('add')}
        title={t('addTitle')}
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
      action={updateTagAction}
      fields={{ tag: tag.key }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { name: tag.name })}
      title={t('editTitle', { name: tag.name })}
      description={t('editDescription')}
      confirmLabel={t('save')}
      tone="primary"
    >
      {fields}
    </ActionDialog>
  );
}
