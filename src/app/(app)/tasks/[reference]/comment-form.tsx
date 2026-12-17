/**
 * @file The form under a task's activity that comments on it, with its
 * files. Its text comes from `tasks.detail.comment` and the picker's from
 * `attachments`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import AttachmentPicker, { type Attaching } from '../../_attachments/attachment-picker';
import { taskMentionChoicesAction } from '../../_tasks/mention-actions';
import { commentOnTaskAction } from './actions';

/**
 * A Markdown field with a button that adds the comment, in any status of
 * the task. Typing "@" offers the people the comment can mention (asked for
 * the first time). While people can attach files, files go with the comment
 * (`AttachmentPicker`, decision 0089), and the button waits, still
 * focusable, while one uploads. A success is a toast and empties the field
 * and the files; a refusal shows above the field and as a toast, and keeps
 * what was typed.
 *
 * @param props - Form props.
 * @param props.task - The task's reference, e.g. `ABC-12`.
 * @param props.attaching - What attaching needs, while people can attach files.
 */
export default function CommentForm({
  task,
  attaching = null,
}: {
  task: string;
  attaching?: Attaching | null;
}) {
  const t = useTranslations('tasks.detail.comment');
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    commentOnTaskAction,
    null,
  );
  // Who the comment can mention: asked for when someone types "@".
  const loadMentions = useCallback(() => taskMentionChoicesAction({ task }), [task]);
  // Whether a file is uploading, which the comment waits for.
  const [uploading, setUploading] = useState(false);

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="task" value={task} />
      <ResultAlert result={result} />
      <MarkdownField
        label={t('label')}
        description={t('hint')}
        name="text"
        rows={6}
        maxLength={REQUEST_TEXT_MAX_LENGTH}
        required
        mentions={loadMentions}
      />
      {attaching && (
        <AttachmentPicker maxFileMb={attaching.maxFileMb} onUploadingChange={setUploading} />
      )}
      <div>
        <Button
          type="submit"
          loading={pending}
          disabled={uploading}
          focusableWhenDisabled={uploading}
        >
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
