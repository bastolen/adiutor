/**
 * @file The form that creates a task in a project (decision 0088): its
 * title, what it's about with its files, its priority and its due date, for a
 * subtask the task it goes under, and for a task made from a request
 * (decision 0090) the request, whose title and description it starts with.
 * Its text comes from `tasks.new.form`, the priorities' from `tasks.priority`
 * and the picker's from `attachments`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import Button from '@/components/ui/button';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import TextField from '@/components/ui/text-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { REQUEST_TEXT_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';
import { requestPath } from '@/lib/requests';
import {
  DEFAULT_TASK_PRIORITY,
  TASK_EARLIEST_DUE,
  TASK_LATEST_DUE,
  projectTasksPath,
  TASK_PRIORITIES,
  taskPath,
} from '@/lib/tasks';

import AttachmentPicker, { type Attaching } from '../../../../_attachments/attachment-picker';
import { taskMentionChoicesAction } from '../../../../_tasks/mention-actions';
import createTaskAction from './actions';

/** A request the new task is made from, as the form starts with it. */
export interface NewTaskRequest {
  /** Its number with the prefix, which the form sends and Cancel goes back to. */
  reference: string;
  /** Its title, the task's to start with. */
  title: string;
  /** Its description as literal Markdown with names for mentions, the task's to start with. */
  description: string;
}

/**
 * Title, description, priority (Normal unless another is chosen) and due
 * date (none unless one is picked). Typing "@" in the description offers the
 * people in the project to mention. While people can attach files, files go
 * with the description (`AttachmentPicker`, decision 0089), and the task
 * waits for them to upload. Everyone who reads the project reads the task,
 * so its links to the staff's pages are kept as text, as the server does.
 * On success the action goes to the new task's page, so the form only shows
 * a refusal, inline and as a toast (`ResultAlert`), and keeps what was
 * typed.
 *
 * @param props - Component props.
 * @param props.projectKey - The project's key, which the form sends and Cancel goes back to (to
 *   the parent, for a subtask).
 * @param props.parent - The task the new one is a subtask of, by its number with its key; left
 *   out for a task of its own.
 * @param props.request - The request the new task is made from and linked to (Cancel goes back
 *   to it when there's no parent); left out for a task of its own.
 * @param props.attaching - What attaching needs, while people can attach files.
 */
export default function NewTaskForm({
  projectKey,
  parent = null,
  request = null,
  attaching = null,
}: {
  projectKey: string;
  parent?: string | null;
  request?: NewTaskRequest | null;
  attaching?: Attaching | null;
}) {
  const t = useTranslations('tasks.new.form');
  const tPriority = useTranslations('tasks.priority');
  const tCommon = useTranslations('common.actions');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(createTaskAction, null);
  // Whether a file is uploading, which the task waits for.
  const [uploading, setUploading] = useState(false);
  // Who the description can mention: asked for when someone types "@".
  const loadMentions = useCallback(
    () => taskMentionChoicesAction({ project: projectKey }),
    [projectKey],
  );
  let cancel = projectTasksPath(projectKey);
  if (parent) {
    cancel = taskPath(parent);
  } else if (request) {
    cancel = requestPath(request.reference);
  }

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        <ResultAlert result={result} errorsOnly />
        <input type="hidden" name="project" value={projectKey} />
        {parent && <input type="hidden" name="parent" value={parent} />}
        {request && <input type="hidden" name="request" value={request.reference} />}
        <TextField
          label={t('titleLabel')}
          name="title"
          maxLength={TASK_TITLE_MAX_LENGTH}
          autoComplete="off"
          required
          disabled={changesOff}
          defaultValue={request?.title}
        />
        <MarkdownField
          label={t('descriptionLabel')}
          name="description"
          rows={8}
          maxLength={REQUEST_TEXT_MAX_LENGTH}
          description={t('descriptionHint')}
          disabled={changesOff}
          mentions={loadMentions}
          defaultValue={request?.description}
        />
        {attaching && !changesOff && (
          <AttachmentPicker maxFileMb={attaching.maxFileMb} onUploadingChange={setUploading} />
        )}
        <SelectField
          label={t('priorityLabel')}
          name="priority"
          options={TASK_PRIORITIES.map((value) => ({
            value,
            label: tPriority('label', { priority: value }),
          }))}
          defaultValue={DEFAULT_TASK_PRIORITY}
          disabled={changesOff}
        />
        <TextField
          label={t('dueLabel')}
          name="due"
          type="date"
          min={TASK_EARLIEST_DUE}
          max={TASK_LATEST_DUE}
          disabled={changesOff}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            loading={pending}
            disabled={changesOff || uploading}
            focusableWhenDisabled={uploading}
          >
            {t('submit')}
          </Button>
          <Button asChild variant="secondary">
            <Link href={cancel}>{tCommon('cancel')}</Link>
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
