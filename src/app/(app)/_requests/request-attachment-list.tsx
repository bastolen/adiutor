/**
 * @file A request's text's files, under the text: the shared attachment list
 * (`_attachments/attachment-list`) fed with a request's files, who removed a
 * file shown by name as the request's page shows people (`personName`) with
 * the mark of a staff member who was signed in as them (decision 0028), and
 * the request's removal action. Its text comes from `attachments`.
 */
import type { ActionResult } from '@/lib/action-result';
import type { RequestAttachmentView } from '@/server/requests';

import AttachmentList, { type ShownAttachment } from '../_attachments/attachment-list';
import { personName, type SideNames } from './request-person';
import SignedInAsMark from './signed-in-as-mark';

/** What removing a file of a request's text needs: the request, and the action that removes it. */
export interface RequestAttachmentRemoval {
  /** The request's number. */
  request: number;
  /** The server action that removes a file (fields `request` and `attachment`). */
  action: (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;
}

/**
 * Maps a request's files to what the shared list shows.
 *
 * @param attachments - The text's files, as the service gave them.
 * @param names - The names of the two sides, for who removed a file.
 * @returns The files as the list shows them; `undefined` stays `undefined`.
 */
export function shownRequestAttachments(
  attachments: readonly RequestAttachmentView[] | undefined,
  names: SideNames,
): ShownAttachment[] | undefined {
  return attachments?.map((attachment) => ({
    id: attachment.id,
    name: attachment.name,
    size: attachment.size,
    preview: attachment.preview,
    removed: attachment.removed && {
      by: personName(attachment.removed.by, names),
      mark: (
        <SignedInAsMark
          mark={attachment.removed.signedInAs}
          author={attachment.removed.by}
          names={names}
          separated={false}
        />
      ),
    },
  }));
}

/**
 * A request text's files as the shared list of tiles, or nothing without any.
 *
 * @param props - List props.
 * @param props.attachments - The text's files, oldest first, as the service gave them.
 * @param props.names - The names of the two sides, for who removed a file.
 * @param props.removal - What removing a file needs, for a reader who may.
 */
export default function RequestAttachmentList({
  attachments,
  names,
  removal = null,
}: {
  attachments: readonly RequestAttachmentView[] | undefined;
  names: SideNames;
  removal?: RequestAttachmentRemoval | null;
}) {
  return (
    <AttachmentList
      attachments={shownRequestAttachments(attachments, names)}
      removal={removal && { action: removal.action, fields: { request: String(removal.request) } }}
    />
  );
}
