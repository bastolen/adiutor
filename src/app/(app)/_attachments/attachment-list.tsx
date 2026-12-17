/**
 * @file The files attached to a text (a request's description, reply or
 * internal note, a task's text), under the text: a tile each, which opens the file in
 * the page's viewer (decision 0058) and has a Download button of its own,
 * with its preview when it has one (from `/attachments/<id>/preview`,
 * decision 0057; a page from its top, a video's frame with a play mark), and
 * in a removed file's place a tile that says who removed it. The service gives
 * only the files the reader may see (a request note's only to the staff).
 * Independent of requests: the caller maps its files to `ShownAttachment`.
 * Its text comes from `attachments`.
 */
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import FileTile from '@/components/ui/file-tile';
import RowAction from '@/components/ui/row-action';
import type { ActionResult } from '@/lib/action-result';
import { formatFileSize } from '@/lib/format';

import attachmentIcon, { previewLook } from './attachment-icon';
import ViewableAttachmentTile from './viewable-attachment-tile';

/** A file as the list shows it: what any text's files have in common. */
export interface ShownAttachment {
  /** The attachment's ID. */
  id: string;
  /** The file's name. */
  name: string;
  /** The file's size in bytes. */
  size: number;
  /** Whether the file has a preview to show on its tile. */
  preview: boolean;
  /** Who removed it, as shown (with an optional mark after the name), or `null` while it's there. */
  removed: { by: string; mark?: ReactNode } | null;
}

/** What removing a file needs: the action, and the fields it takes besides the file. */
export interface AttachmentRemoval {
  /** The server action that removes a file (its fields plus `attachment`). */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  /** The fields the action takes besides `attachment`, e.g. the request's number. */
  fields: Record<string, string>;
}

/**
 * How many files a text has that aren't removed: what counts towards the
 * most it may have.
 *
 * @param attachments - The text's files, as the service gave them.
 * @returns How many.
 */
export function attachedCount(attachments: readonly { removed: unknown }[] | undefined): number {
  return attachments?.filter((attachment) => attachment.removed === null).length ?? 0;
}

/**
 * A text's files as a list of tiles, or nothing without any. A removed
 * file's tile is dashed, without a link, and says who removed it (and the
 * mark the caller gives). With `removal` (for a reader who may remove files),
 * each file has a Remove button, which asks first; focus then goes to the
 * card's heading (`RowAction`).
 *
 * @param props - List props.
 * @param props.attachments - The text's files, oldest first, as the service gave them.
 * @param props.removal - What removing a file needs, for a reader who may.
 */
export default function AttachmentList({
  attachments,
  removal = null,
}: {
  attachments: readonly ShownAttachment[] | undefined;
  removal?: AttachmentRemoval | null;
}) {
  const t = useTranslations('attachments');
  const locale = useLocale();
  if (!attachments || attachments.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t('label', { count: attachments.length })}
      className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2"
    >
      {attachments.map((attachment) => {
        const Icon = attachmentIcon(attachment.name);
        const icon = <Icon aria-hidden="true" />;
        if (attachment.removed) {
          const { by, mark } = attachment.removed;
          return (
            <li key={attachment.id}>
              <FileTile
                name={attachment.name}
                detail={t('removedBy', { name: by })}
                icon={icon}
                gone
              >
                <span className="flex flex-wrap items-center gap-1 text-xs">{mark}</span>
              </FileTile>
            </li>
          );
        }
        const href = `/attachments/${attachment.id}`;
        const size = formatFileSize(attachment.size, locale);
        return (
          <li key={attachment.id}>
            <ViewableAttachmentTile
              id={attachment.id}
              name={attachment.name}
              detail={size}
              icon={icon}
              thumbnail={attachment.preview ? `${href}/preview` : undefined}
              {...previewLook(attachment.name)}
              openLabel={t('open', { name: attachment.name, size })}
              downloadLabel={t('download', { name: attachment.name, size })}
              actions={
                removal && (
                  <RowAction
                    action={removal.action}
                    fields={{ ...removal.fields, attachment: attachment.id }}
                    label={t('removeShort')}
                    ariaLabel={t('remove', { name: attachment.name })}
                    variant="danger-subtle"
                    confirm={{
                      title: t('removeTitle', { name: attachment.name }),
                      description: t('removeDescription'),
                      confirmLabel: t('removeConfirm'),
                    }}
                    allowedWhileSignedInAs
                  />
                )
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
