/**
 * @file What follows the time of a task's description or comment that was
 * edited: a separator and the "Edited" mark (`VersionsMark`), which opens
 * the text's earlier versions for the staff who read the project. Its text
 * comes from `tasks.detail.edit`.
 */
import { useLocale, useTranslations } from 'next-intl';

import VersionsMark from '@/components/ui/versions-mark';
import { formatDateTime } from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import type { TaskTextView } from '@/server/tasks';

import { useTaskPersonName } from '../../_tasks/task-person';
import TaskText, { type TaskTextSource } from '../../_tasks/task-text';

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
 * @returns The note, or nothing.
 */
export default function TaskEditedNote({
  text,
  id,
  source,
}: {
  text: TaskTextView;
  id: string;
  source: TaskTextSource;
}) {
  const t = useTranslations('tasks.detail.edit');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  const nameOf = useTaskPersonName();
  if (!text.editedAt) {
    return null;
  }
  const versions = text.versions && text.versions.length > 0 && (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-5">
        {text.versions.map((version, index) => (
          // eslint-disable-next-line react/no-array-index-key -- Versions only ever come newest first, and none has an ID of its own on the page.
          <li key={index} className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">
              {t('versionLine', {
                name: nameOf(version.editedBy),
                time: formatDateTime(version.at, locale, timeZone),
              })}
            </p>
            <TaskText
              text={version}
              id={`${id}-version-${index}`}
              className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground"
              source={source}
            />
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
        when={t('editedAt', { time: formatDateTime(text.editedAt, locale, timeZone) })}
        title={t('versionsTitle')}
        description={t('versionsDescription')}
        versions={versions}
        size="wide"
      />
    </>
  );
}
