/**
 * @file A project's description on its Overview, for a reader who may edit
 * it: the text with a pencil beside it, which swaps the text for the editor.
 * Its text comes from `projects.overview.about.edit`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { useToast } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import { describeProjectAction } from './settings/actions';

/** Props for {@link EditableDescription}. */
interface EditableDescriptionProps {
  /** The project's key, e.g. `WEB`. */
  project: string;
  /** The description as it's stored, in Markdown, which the editor starts from; may be empty. */
  markdown: string;
  /** The description as it reads (or the note that there's none), rendered on the server. */
  children: ReactNode;
}

/**
 * The description with a pencil (named "Edit description") beside it. The
 * pencil swaps the text for a Markdown editor holding it, with Save
 * description and Cancel, as the Description row on the project's Settings
 * saves it (`describeProjectAction`). Saving refreshes the page, so the text
 * shows as saved; a success is a toast, a refusal shows above the editor and
 * as a toast, and the editor stays open with what was typed. Cancel, and a
 * save, put the text back and focus on the pencil again. The description may
 * be emptied.
 *
 * Whether the reader may edit it is decided on the server: the page only
 * renders this for a reader with `project:edit` while the project isn't
 * archived, and the action checks it again.
 *
 * @returns The text and its pencil, or the editor.
 */
export default function EditableDescription({
  project,
  markdown,
  children,
}: EditableDescriptionProps) {
  const t = useTranslations('projects.overview.about.edit');
  const tCommon = useTranslations('common');
  const showToast = useToast();
  const [editing, setEditing] = useTransientState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Set when the editor closes, so the pencil takes focus once it's back.
  const backToButton = useRef(false);
  // Toasts a success as soon as the action returns, and closes the editor.
  const run = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await describeProjectAction(previous, formData);
      if (next.ok) {
        if (showToast && next.message) {
          showToast(next.message, { tone: 'success' });
        }
        backToButton.current = true;
        setEditing(false);
      }
      return next;
    },
    [setEditing, showToast],
  );
  const [result, formAction, pending, onSubmit] = useTransientActionState(run, null);

  useEffect(() => {
    if (!editing && backToButton.current) {
      backToButton.current = false;
      button.current?.focus();
    }
  }, [editing]);

  if (editing) {
    return (
      <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-3">
        <input type="hidden" name="project" value={project} />
        <ResultAlert result={result} errorsOnly />
        <MarkdownField
          label={t('label')}
          name="description"
          rows={10}
          maxLength={REQUEST_TEXT_MAX_LENGTH}
          defaultValue={markdown}
          description={t('hint')}
          autoFocus
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={pending}>
            {t('save')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              backToButton.current = true;
              setEditing(false);
            }}
          >
            {tCommon('actions.cancel')}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <Button
        ref={button}
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t('button')}
        title={t('button')}
        onClick={() => setEditing(true)}
      >
        <Pencil aria-hidden="true" />
      </Button>
    </div>
  );
}
