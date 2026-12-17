/**
 * @file The form under a task's activity that comments on it. Its text
 * comes from `tasks.detail.comment`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import { commentOnTaskAction } from './actions';

/**
 * A Markdown field with a button that adds the comment, in any status of
 * the task. The field takes no mentions and no files, as tasks have
 * neither. A success is a toast and empties the field; a refusal shows
 * above the field and as a toast, and keeps what was typed.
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
      />
      <div>
        <Button type="submit" loading={pending}>
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
