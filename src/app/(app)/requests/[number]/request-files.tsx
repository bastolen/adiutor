/**
 * @file The Files card of a request's page, under its details: every file on
 * the request the reader may open, wherever its text is, so they're easy to
 * find (`getRequest`'s `files`). Each row has the file's preview or icon, its
 * name, its size and where it was sent (the description, a reply or an
 * internal note, by its author and date), which links to that text; the row
 * opens the file in the page's viewer, and has a Download button of its own.
 * The first few show, then "Show all". Its text comes from
 * `attachments` and, for where a file was sent, `requests.attachments`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import { createElement } from 'react';

import Card from '@/components/ui/card';
import ShowMoreList from '@/components/ui/show-more-list';
import formatDate, { formatFileSize } from '@/lib/format';
import {
  DESCRIPTION_ANCHOR,
  entryAnchor,
  formatRequestNumber,
  requestPathAt,
} from '@/lib/requests';
import type { RequestDetail, RequestFileView } from '@/server/requests';

import attachmentIcon, { previewLook } from '../../_attachments/attachment-icon';
import TextSourceLink from '../../_attachments/text-source-link';
import ViewableAttachmentRow from '../../_attachments/viewable-attachment-row';
import { personName, requestSideNames } from '../../_requests/request-person';

/** How many files the card shows until "Show all" is pressed. */
export const FILES_SHOWN = 5;

/**
 * The Files card, or nothing for a request without files the reader may
 * open. Removed files aren't listed: their place in their text says who
 * removed them.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 */
export default async function RequestFiles({ detail }: { detail: RequestDetail }) {
  if (detail.files.length === 0) {
    return null;
  }
  const files = await getTranslations('attachments');
  const t = await getTranslations('requests.attachments');
  const [locale, timeZone] = await Promise.all([getLocale(), getTimeZone()]);
  const names = requestSideNames(detail);
  const reference = formatRequestNumber(detail.prefix, detail.number);

  /**
   * Where a file was sent, as the link to that text says it.
   *
   * @param entry - The reply or note it was sent with; `null` for the description.
   * @returns The link's text.
   */
  const sentWith = (entry: RequestFileView['entry']): string => {
    if (entry === null) {
      return files('overview.fromDescription');
    }
    const values = {
      own: entry.author.isViewer ? 'yes' : 'no',
      name: personName(entry.author, names),
      date: formatDate(entry.at, locale, timeZone),
    };
    return entry.kind === 'note' ? t('fromNote', values) : t('fromReply', values);
  };

  const count = detail.files.length;
  return (
    <Card title={files('overview.title', { count })}>
      <ShowMoreList
        label={files('overview.listLabel')}
        shown={FILES_SHOWN}
        moreLabel={files('overview.showAll', { count })}
        items={detail.files.map((file) => {
          const size = formatFileSize(file.size, locale);
          const anchor = file.entry === null ? DESCRIPTION_ANCHOR : entryAnchor(file.entry.id);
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
                    <TextSourceLink href={requestPathAt(reference, anchor)} anchor={anchor}>
                      {sentWith(file.entry)}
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
