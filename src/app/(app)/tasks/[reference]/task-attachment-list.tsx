/**
 * @file A task's text's files, under the text (decision 0089): the shared
 * attachment list (`_attachments/attachment-list`) fed with a task's files,
 * who removed a file named as the task's page names people
 * (`useTaskPersonName`), and the task's removal action for a reader who may
 * remove them (`mayRemove`, the same for every file of one text). Its text
 * comes from `attachments`.
 */
import type { TaskAttachmentView } from '@/server/tasks';

import AttachmentList from '../../_attachments/attachment-list';
import { useTaskPersonName } from '../../_tasks/task-person';
import { removeTaskAttachmentAction } from './actions';

/**
 * A task text's files as the shared list of tiles, or nothing without any,
 * each with a Remove button for a reader who may remove them.
 *
 * @param props - List props.
 * @param props.task - The task's reference, e.g. `ABC-12`, which the removal sends.
 * @param props.attachments - The text's files, oldest first, as the service gave them.
 */
export default function TaskAttachmentList({
  task,
  attachments,
}: {
  task: string;
  attachments: readonly TaskAttachmentView[] | undefined;
}) {
  const nameOf = useTaskPersonName();
  const removes = attachments?.some((attachment) => attachment.mayRemove) ?? false;
  return (
    <AttachmentList
      attachments={attachments?.map(({ id, name, size, preview, removed }) => ({
        id,
        name,
        size,
        preview,
        removed: removed && { by: nameOf(removed.by) },
      }))}
      removal={removes ? { action: removeTaskAttachmentAction, fields: { task } } : null}
    />
  );
}
