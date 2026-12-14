/**
 * @file The staff's "Change tags" dialog on a request's page (decision
 * 0073): a searchable multi-select of the tags the staff manage, the
 * request's tags chosen. Only the staff see tags. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import MultiSelectField, { type MultiSelectOption } from '@/components/ui/multi-select-field';
import { MAX_TAGS_PER_REQUEST } from '@/lib/input-rules';
import type { TagTone } from '@/lib/requests';

import TagBadge from '../../_requests/tag-badge';
import { changeTagsAction } from './actions';

/** A tag the dialog offers. */
export interface TagChoice {
  /** Its key, which the form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** The tone it's shown in. */
  tone: TagTone;
  /** Whether it's archived: it can't be added, but a request that has it can lose it. */
  archived: boolean;
}

/**
 * The dialog's field: the active tags, and an archived one only while the
 * request has it (shown, and removable, but not to be added again). The tags
 * the request had when the dialog opened go with it (`was_tag`), so only what
 * the editor changed is saved: a tag a colleague added or removed since this
 * page loaded, which the editor left alone, stays as the colleague left it.
 * Both are kept while the dialog is open, also when the page behind it is
 * refreshed, so they stay what the editor saw.
 *
 * @param props - Component props.
 * @param props.choices - Every tag, archived ones too.
 * @param props.current - The keys of the request's tags.
 */
function TagFields({
  choices,
  current,
}: {
  choices: readonly TagChoice[];
  current: readonly string[];
}) {
  const t = useTranslations('requests.controls');
  const [started] = useState(() => ({
    options: choices
      .filter(({ key, archived }) => !archived || current.includes(key))
      .map(({ key, name, tone, archived }): MultiSelectOption => ({
        value: key,
        label: name,
        disabled: archived,
        /**
         * Draws the tag as it's shown everywhere: its name in a badge of its tone.
         *
         * @param label - The name, with what matched the search marked.
         * @returns The tag's badge.
         */
        render: (label) => <TagBadge name={label} tone={tone} wrap />,
      })),
    current,
  }));

  return (
    <>
      {started.current.map((key) => (
        <input key={key} type="hidden" name="was_tag" value={key} />
      ))}
      <MultiSelectField
        label={t('tagsLabel')}
        name="tag"
        options={started.options}
        defaultValue={started.current}
        max={MAX_TAGS_PER_REQUEST}
        placeholder={t('addTags')}
        emptyText={t('noTagsChosen')}
      />
    </>
  );
}

/**
 * A button that opens a dialog to change a request's tags. Each tag added
 * or removed shows in the request's history, which only the staff see.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.choices - Every tag, archived ones too.
 * @param props.current - The keys of the request's tags.
 */
export default function ChangeTags({
  request,
  choices,
  current,
}: {
  request: number;
  choices: readonly TagChoice[];
  current: readonly string[];
}) {
  const t = useTranslations('requests.controls');
  const tActions = useTranslations('common.actions');
  return (
    <ActionDialog
      action={changeTagsAction}
      fields={{ request: String(request) }}
      triggerLabel={tActions('change')}
      triggerAriaLabel={t('changeTags')}
      triggerVariant="quiet"
      title={t('tagsTitle')}
      description={t('tagsDescription', { maximum: MAX_TAGS_PER_REQUEST })}
      confirmLabel={t('saveTags')}
      tone="primary"
      allowedWhileSignedInAs
    >
      <TagFields choices={choices} current={current} />
    </ActionDialog>
  );
}
