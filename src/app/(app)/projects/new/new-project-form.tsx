/**
 * @file The form that creates a project (decision 0088): its name, its key
 * and what it's about. Its text comes from `projects.new.form`, which the
 * page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import TextField from '@/components/ui/text-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { NAME_MAX_LENGTH, REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { PROJECT_KEY_MAX_LENGTH, projectKeyFromName } from '@/lib/projects';

import createProjectAction from './actions';

/** The key the key field's hint shows as an example until one is typed or suggested. */
const EXAMPLE_KEY = 'WEB';

/**
 * Name, key and description. The key follows the name as it's typed
 * (`projectKeyFromName`) until it's typed in itself, and is always shown in
 * capitals, as it's saved; its hint shows the task numbers it gives. On
 * success the action goes to the new project's page, so the form only shows
 * a refusal, and keeps what was typed.
 *
 * What's typed is a draft that survives leaving the page and coming back
 * (plain state, like the fields the browser keeps itself).
 */
export default function NewProjectForm() {
  const t = useTranslations('projects.new.form');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    createProjectAction,
    null,
  );
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyEdited, setKeyEdited] = useState(false);

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <ChangesFieldset>
        <ResultAlert result={result} errorsOnly />
        <TextField
          label={t('nameLabel')}
          name="name"
          maxLength={NAME_MAX_LENGTH}
          required
          autoComplete="off"
          placeholder={t('namePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (!keyEdited) {
              setKey(projectKeyFromName(event.target.value));
            }
          }}
          disabled={changesOff}
        />
        <TextField
          label={t('keyLabel')}
          name="key"
          maxLength={PROJECT_KEY_MAX_LENGTH}
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono uppercase"
          description={t('keyDescription', { key: key || EXAMPLE_KEY })}
          value={key}
          onChange={(event) => {
            setKey(event.target.value.toUpperCase());
            setKeyEdited(true);
          }}
          disabled={changesOff}
        />
        <MarkdownField
          label={t('descriptionLabel')}
          name="description"
          rows={8}
          maxLength={REQUEST_TEXT_MAX_LENGTH}
          description={t('descriptionHint')}
          disabled={changesOff}
        />
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('submit')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
