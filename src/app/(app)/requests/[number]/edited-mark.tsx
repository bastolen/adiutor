/**
 * @file The "Edited" mark after the time of an edited description or reply:
 * for the staff a button that opens its earlier versions, for everyone else
 * a word with the edit's time on hover. Changed logged time gets the same
 * mark as "Changed", which opens how it was logged and changed. Its text
 * comes from `requests.edit` (`requests.time` for logged time), which the
 * page passes through `ClientMessages`. The mark itself is `VersionsMark`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import VersionsMark from '@/components/ui/versions-mark';
import { formatDateTime } from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';

/**
 * "Edited", with when on hover. With `versions` (the staff's), it's a button
 * that opens a dialog with the text's earlier versions, rendered on the
 * server, wide because a text can hold code and tables; Escape and the close
 * button return focus to it. For logged time (`of="time"`) it reads
 * "Changed", and its dialog, of the usual width, lists how the time was
 * logged and changed.
 *
 * @param props - Component props.
 * @param props.editedAt - When the text or time was last changed.
 * @param props.versions - The earlier versions, rendered, for the staff only.
 * @param props.of - What was changed: a text (the default) or logged time.
 */
export default function EditedMark({
  editedAt,
  versions = null,
  of = 'text',
}: {
  editedAt: Date;
  versions?: ReactNode;
  of?: 'text' | 'time';
}) {
  const tEdit = useTranslations('requests.edit');
  const tTime = useTranslations('requests.time');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  const time = formatDateTime(editedAt, locale, timeZone);
  const words =
    of === 'time'
      ? {
          mark: tTime('changedMark'),
          when: tTime('changedAt', { time }),
          title: tTime('versionsTitle'),
          description: tTime('versionsDescription'),
        }
      : {
          mark: tEdit('edited'),
          when: tEdit('editedAt', { time }),
          title: tEdit('versionsTitle'),
          description: tEdit('versionsDescription'),
        };
  return <VersionsMark {...words} versions={versions} size={of === 'text' ? 'wide' : 'md'} />;
}
