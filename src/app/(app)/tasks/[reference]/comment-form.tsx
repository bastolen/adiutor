/**
 * @file The form under a task's activity that comments on it. Its text
 * comes from `tasks.detail.comment`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import { taskMentionChoicesAction } from '../../_tasks/mention-actions';
import { commentOnTaskAction } from './actions';

/**
 * A Markdown field with a button that adds the comment, in any status of
 * the task. Typing "@" offers the people the comment can mention (asked for
 * the first time); the field takes no files, as tasks have none. A success
 * is a toast and empties the field; a refusal shows above the field and as
 * a toast, and keeps what was typed.
 *
 * @param props - Form props.
 * @param props.task - The task's reference, e.g. `ABC-12`.
 */
export default function CommentForm({ task }: { task: string }) {
  const t = useTranslations('tasks.detail.comment');
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    commentOnTaskAction,
    null,
  );
  // Who the comment can mention: asked for when someone types "@".
  const loadMentions = useCallback(() => taskMentionChoicesAction({ task }), [task]);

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
      <div>
        <Button type="submit" loading={pending}>
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
