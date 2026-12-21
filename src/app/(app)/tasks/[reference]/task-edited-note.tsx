/**
 * @file What follows the time of a task's description or comment that was
 * edited: a separator and the "Edited" mark (`VersionsMark`), which opens
 * the text's earlier versions for the staff who read the project. A staff
 * Admin deletes a version for good there (decision 0099), and a deleted one
 * says so. Its text comes from `tasks.detail.edit`.
 */
import { useTranslations } from 'next-intl';

import RowAction from '@/components/ui/row-action';
import VersionsMark from '@/components/ui/versions-mark';
import useReaderTimes from '@/lib/i18n/reader-times';
import type { TaskTextView } from '@/server/tasks';

import { useTaskPersonName } from '../../_tasks/task-person';
import TaskText, { type TaskTextSource } from '../../_tasks/task-text';
import { deleteTaskVersionAction } from './actions';

/**
 * "· Edited" after a text's time, with when on hover, or nothing for a text
 * that was never edited. The staff who read the project, who get the text's
 * versions from the service (`maySeeTaskVersions`), get a button that opens
 * them, newest first, each as it read and with who changed it and when, and
 * after them how many older ones there are besides (the service gives at
 * most `SHOWN_TASK_TEXT_VERSIONS`); everyone else gets the word.
 *
 * @param props - Component props.
 * @param props.text - The text, with when it was edited and (for the staff) its versions.
 * @param props.id - A name no other text on the page has, for the versions' own IDs.
 * @param props.source - Where the text is from, for the versions' notes on copied code.
 * @param props.deleteFrom - The task, as its address names it, for a reader who may delete its
 *   versions for good (`project:delete`); `null` for everyone else.
 * @returns The note, or nothing.
 */
export default function TaskEditedNote({
  text,
  id,
  source,
  deleteFrom = null,
}: {
  text: TaskTextView;
  id: string;
  source: TaskTextSource;
  deleteFrom?: string | null;
}) {
  const t = useTranslations('tasks.detail.edit');
  const times = useReaderTimes();
  const nameOf = useTaskPersonName();
  if (!text.editedAt) {
    return null;
  }
  const versions = text.versions && text.versions.length > 0 && (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-5">
        {text.versions.map((version) => (
          <li key={version.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t('versionLine', {
                  name: nameOf(version.editedBy),
                  time: times.dateTime(version.at),
                })}
              </p>
              {deleteFrom !== null && !version.deleted && (
                <RowAction
                  action={deleteTaskVersionAction}
                  fields={{ task: deleteFrom, version: version.id }}
                  label={t('deleteVersion')}
                  ariaLabel={t('deleteVersionLabel', { time: times.dateTime(version.at) })}
                  variant="danger-subtle"
                  confirm={{
                    title: t('deleteVersionTitle'),
                    description: t('deleteVersionDescription'),
                    confirmLabel: t('deleteVersionConfirm'),
                  }}
                  confirmFirst
                />
              )}
            </div>
            {version.deleted ? (
              <p className="text-sm text-muted-foreground italic">{t('versionDeleted')}</p>
            ) : (
              <TaskText
                text={version}
                id={`${id}-version-${version.id}`}
                className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground"
                source={source}
              />
            )}
          </li>
        ))}
      </ol>
      {text.olderVersions !== undefined && (
        <p className="text-xs text-muted-foreground">
          {t('olderVersions', { count: text.olderVersions })}
        </p>
      )}
    </div>
  );
  return (
    <>
      <span aria-hidden="true">·</span>
      <VersionsMark
        mark={t('edited')}
        when={t('editedAt', { time: times.dateTime(text.editedAt) })}
        title={t('versionsTitle')}
        description={t('versionsDescription')}
        versions={versions}
        size="wide"
      />
    </>
  );
}
