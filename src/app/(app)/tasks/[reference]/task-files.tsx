/**
 * @file The Files card of a task's page, under its details (decision 0089):
 * every file on the task, wherever its text is, so they're easy to find
 * (`getTask`'s `files`). Each row has the file's preview or icon, its name,
 * its size and where it was sent (the description, or a comment by its
 * author and date), which links to that text, also when the comment is
 * further back than the page shows (`taskPathAt`); the row opens the file in
 * the page's viewer, and has a Download button of its own. The first few
 * show, then "Show all". Its text comes from `attachments` and
 * `tasks.attachments`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import { createElement } from 'react';

import Card from '@/components/ui/card';
import ShowMoreList from '@/components/ui/show-more-list';
import formatDate, { formatFileSize } from '@/lib/format';
import { TASK_DESCRIPTION_ANCHOR, taskCommentAnchor, taskPathAt } from '@/lib/tasks';
import type { TaskFileView, TaskView } from '@/server/tasks';

import attachmentIcon, { previewLook } from '../../_attachments/attachment-icon';
import TextSourceLink from '../../_attachments/text-source-link';
import ViewableAttachmentRow from '../../_attachments/viewable-attachment-row';

/** How many files the card shows until "Show all" is pressed. */
export const FILES_SHOWN = 5;

/**
 * The Files card, or nothing for a task without files. Removed files aren't
 * listed: their place in their text says who removed them.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 */
export default async function TaskFiles({ task }: { task: TaskView }) {
  if (task.files.length === 0) {
    return null;
  }
  const files = await getTranslations('attachments');
  const t = await getTranslations('tasks.attachments');
  const tPerson = await getTranslations('tasks.person');
  const [locale, timeZone] = await Promise.all([getLocale(), getTimeZone()]);

  /**
   * Where a file was sent, as the link to that text says it.
   *
   * @param comment - The comment it was sent with; `null` for the description.
   * @returns The link's text.
   */
  const sentWith = (comment: TaskFileView['comment']): string =>
    comment === null
      ? files('overview.fromDescription')
      : t('fromComment', {
          own: comment.author.isViewer ? 'yes' : 'no',
          name: comment.author.name ?? tPerson('someone'),
          date: formatDate(comment.at, locale, timeZone),
        });

  const count = task.files.length;
  return (
    <Card title={files('overview.title', { count })}>
      <ShowMoreList
        label={t('listLabel')}
        shown={FILES_SHOWN}
        moreLabel={files('overview.showAll', { count })}
        items={task.files.map((file) => {
          const size = formatFileSize(file.size, locale);
          const anchor =
            file.comment === null ? TASK_DESCRIPTION_ANCHOR : taskCommentAnchor(file.comment.id);
          return {
            key: file.id,
            content: (
              <ViewableAttachmentRow
                id={file.id}
                name={file.name}
                // Its size, then where it was sent on a line of its own: a long name wraps without a separator left over.
                detail={
                  <span className="flex flex-col items-start">
                    <span>{size}</span>
                    <TextSourceLink
                      href={taskPathAt(task.reference, anchor, file.comment?.earlier ?? 0)}
                      anchor={anchor}
                    >
                      {sentWith(file.comment)}
                    </TextSourceLink>
                  </span>
                }
                icon={createElement(attachmentIcon(file.name), { 'aria-hidden': true })}
                thumbnail={file.preview ? `/attachments/${file.id}/preview` : undefined}
                {...previewLook(file.name)}
                openLabel={files('open', { name: file.name, size })}
                downloadLabel={files('download', { name: file.name, size })}
              />
            ),
          };
        })}
      />
    </Card>
  );
}
