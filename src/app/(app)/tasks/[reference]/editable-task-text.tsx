/**
 * @file A task's description or comment that its reader may edit: the text
 * with an Edit button beside it, which swaps the text for the editor. Its
 * text comes from `tasks.detail.edit` and the picker's from `attachments`,
 * which the page passes through `ClientMessages`.
 */
'use client';

import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { useToast } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';

import AttachmentPicker, { type Attaching } from '../../_attachments/attachment-picker';
import { taskMentionChoicesAction } from '../../_tasks/mention-actions';
import { editTaskCommentAction, editTaskDescriptionAction } from './actions';

/** Props for {@link EditableTaskText}. */
interface EditableTaskTextProps {
  /** The task's reference, e.g. `ABC-12`. */
  task: string;
  /** The comment's ID; `null` for the task's description. */
  comment: string | null;
  /**
   * What the editor starts from (the text with its mentions as ones that are
   * being written), and how many times it was edited.
   */
  edit: { markdown: string; edits: number };
  /** The text as it reads, rendered on the server. */
  children: ReactNode;
  /** What attaching needs, while people can attach files. */
  attaching?: Attaching | null;
  /** How many files the text has (removed ones aside), which count towards the most it may have. */
  attached?: number;
}

/**
 * The text with an Edit button (a pencil, named "Edit description" or "Edit
 * comment") beside it. The button swaps the text for a Markdown editor
 * holding it, with Save and Cancel; its mentions are there to keep or
 * remove, and typing "@" offers the people the text can mention. While
 * people can attach files, the editor can add files to the text too
 * (`AttachmentPicker`, while the text has room for more, decision 0089), and
 * Save waits, still focusable, while one uploads. Saving refreshes the page,
 * so the text shows as saved; a success is a toast, a refusal shows above
 * the editor and as a toast, and the editor stays open with what was typed. Cancel, and a save,
 * put the text back and focus on the Edit button again. A description may
 * be emptied; a comment may not.
 *
 * Whether the reader may edit the text is decided on the server: the page
 * only renders this for a text that came with `edit`.
 *
 * @returns The text and its button, or the editor.
 */
export default function EditableTaskText({
  task,
  comment,
  edit,
  children,
  attaching = null,
  attached = 0,
}: EditableTaskTextProps) {
  const t = useTranslations('tasks.detail.edit');
  const tCommon = useTranslations('common');
  const showToast = useToast();
  const [editing, setEditing] = useTransientState(false);
  // How many times the text had been edited when the editor opened. A refusal refreshes the page
  // behind the open editor, but the editor keeps this count: saving again is refused again, rather
  // than replacing the colleague's edit that the editor doesn't show.
  const [startedAt, setStartedAt] = useState(edit.edits);
  // Whether a file is uploading, which Save waits for.
  const [uploading, setUploading] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Set when the editor closes, so the Edit button takes focus once it's back.
  const backToButton = useRef(false);
  // Toasts a success as soon as the action returns, and closes the editor.
  const run = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await (comment === null
        ? editTaskDescriptionAction(previous, formData)
        : editTaskCommentAction(previous, formData));
      if (next.ok) {
        if (showToast && next.message) {
          showToast(next.message, { tone: 'success' });
        }
        backToButton.current = true;
        setEditing(false);
      }
      return next;
    },
    [comment, setEditing, showToast],
  );
  const [result, formAction, pending, onSubmit] = useTransientActionState(run, null);
  const name = comment === null ? t('editDescription') : t('editComment');
  // Who the text can mention: asked for when someone types "@".
  const loadMentions = useCallback(() => taskMentionChoicesAction({ task }), [task]);

  useEffect(() => {
    if (!editing && backToButton.current) {
      backToButton.current = false;
      button.current?.focus();
    }
  }, [editing]);

  if (editing) {
    return (
      <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-3">
        <input type="hidden" name="task" value={task} />
        {comment !== null && <input type="hidden" name="comment" value={comment} />}
        <input type="hidden" name="edits" value={startedAt} />
        <ResultAlert result={result} errorsOnly />
        <MarkdownField
          label={comment === null ? t('descriptionLabel') : t('commentLabel')}
          name="text"
          rows={comment === null ? 10 : 6}
          maxLength={REQUEST_TEXT_MAX_LENGTH}
          required={comment !== null}
          defaultValue={edit.markdown}
          autoFocus
          mentions={loadMentions}
        />
        {attaching && attached < MAX_ATTACHMENTS_PER_TEXT && (
          <AttachmentPicker
            maxFileMb={attaching.maxFileMb}
            attached={attached}
            onUploadingChange={setUploading}
          />
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            loading={pending}
            disabled={uploading}
            focusableWhenDisabled={uploading}
          >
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
        aria-label={name}
        title={name}
        onClick={() => {
          setStartedAt(edit.edits);
          setEditing(true);
        }}
      >
        <Pencil aria-hidden="true" />
      </Button>
    </div>
  );
}
