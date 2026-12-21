/**
 * @file What follows the time of a description or reply that was edited: a
 * separator and the "Edited" mark, with the text's earlier versions rendered
 * for the staff, and the mark of an edit made while signed in as its editor
 * for the readers who may know. A staff Admin deletes a version for good
 * there (decision 0099), and a deleted one says so. Its text comes from `requests.edit` (and the
 * mark's from `requests.signedInAs`).
 */
import { useTranslations } from 'next-intl';

import RowAction from '@/components/ui/row-action';
import useReaderTimes from '@/lib/i18n/reader-times';
import type { RequestText as RequestTextValue } from '@/server/requests';

import { personName, type SideNames } from '../../_requests/request-person';
import RequestText, { type TextSource } from '../../_requests/request-text';
import SignedInAsMark from '../../_requests/signed-in-as-mark';
import { deleteVersionAction } from './actions';
import EditedMark from './edited-mark';

/**
 * "· Edited" after a text's time, or nothing for a text that was never
 * edited. The staff, who get the text's versions from the service, get them
 * here too, newest first, each as it read and with who changed it and when,
 * and after them how many older ones there are besides (the service gives
 * at most `SHOWN_TEXT_VERSIONS`).
 * An edit a staff member made while signed in as its editor says so, after
 * "Edited" for the last edit and under its line for a version, to the
 * readers the service tells.
 *
 * @param props - Component props.
 * @param props.text - The text, with when it was edited and (for the staff) its versions.
 * @param props.id - A name no other text on the page has, for the versions' own IDs.
 * @param props.source - Where the text is from, for the versions' notes on copied code.
 * @param props.names - The names of the two sides.
 * @param props.staffOnly - Whether only the staff read the text (an internal note, or an internal
 *   request's), whose versions link to the staff's pages as it does.
 * @param props.deleteFrom - The request's number, for a reader who may delete its versions for
 *   good (`requests:delete`); `null` for everyone else.
 * @returns The note, or nothing.
 */
export default function EditedNote({
  text,
  id,
  source,
  names,
  staffOnly = false,
  deleteFrom = null,
}: {
  text: RequestTextValue;
  id: string;
  source: TextSource;
  names: SideNames;
  staffOnly?: boolean;
  deleteFrom?: number | null;
}) {
  const t = useTranslations('requests.edit');
  const times = useReaderTimes();
  if (!text.editedAt) {
    return null;
  }
  const versions = text.versions && (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-5">
        {text.versions.map((version) => (
          <li key={version.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t('versionLine', {
                  name: personName(version.editedBy, names),
                  time: times.dateTime(version.at),
                })}
              </p>
              {deleteFrom !== null && !version.deleted && (
                <RowAction
                  action={deleteVersionAction}
                  fields={{ request: String(deleteFrom), version: version.id }}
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
            {version.signedInAs && (
              <p className="text-xs">
                <SignedInAsMark
                  mark={version.signedInAs}
                  author={version.editedBy}
                  names={names}
                  kind="edit"
                  separated={false}
                />
              </p>
            )}
            {version.deleted ? (
              <p className="text-sm text-muted-foreground italic">{t('versionDeleted')}</p>
            ) : (
              <RequestText
                text={{ text: version.text, format: version.format }}
                id={`${id}-version-${version.id}`}
                className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground"
                source={source}
                names={names}
                staffOnly={staffOnly}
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
      <EditedMark editedAt={text.editedAt} versions={versions} />
      {text.editedSignedInAs && (
        <SignedInAsMark
          mark={text.editedSignedInAs}
          author={text.editedSignedInAs.editedBy}
          names={names}
          kind="edit"
        />
      )}
    </>
  );
}
