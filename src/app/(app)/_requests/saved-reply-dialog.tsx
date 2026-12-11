/**
 * @file The dialog that adds a saved reply or edits one (decision 0074): a
 * staff member's own, on their account's Preferences tab, or a shared one, on
 * the Requests tab of Settings. Its text comes from `requests.savedReplies`,
 * which those pages pass through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import MarkdownField from '@/components/ui/markdown/markdown-field';
import TextField from '@/components/ui/text-field';
import { REQUEST_TEXT_MAX_LENGTH, SAVED_REPLY_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { addSavedReplyAction, updateSavedReplyAction } from './saved-reply-actions';

/** A saved reply as the dialog edits it. */
interface EditedReply {
  /** Its ID, which the form sends. */
  id: string;
  /** Its title. */
  title: string;
  /** Its text, with its placeholders as written. */
  body: string;
}

/** Props for {@link SavedReplyDialog}. */
interface SavedReplyDialogProps {
  /** The reply to edit; without one, the dialog adds a reply. */
  reply?: EditedReply;
  /** Whether it's about the shared replies rather than the staff member's own. */
  shared: boolean;
}

/**
 * A button that opens a dialog with a reply's title and its text, written in
 * the Markdown field, whose toolbar offers the placeholders filled in when
 * the reply is put in: "Add reply" for a new one, or "Edit" (named with the
 * reply for screen readers) for one that's there. A success is a toast; a
 * refusal stays in the dialog, with what was typed.
 */
export default function SavedReplyDialog({ reply = undefined, shared }: SavedReplyDialogProps) {
  const t = useTranslations('requests.savedReplies');
  const kind = shared ? 'shared' : 'own';
  const fields = (
    <>
      <TextField
        label={t('titleLabel')}
        name="title"
        maxLength={SAVED_REPLY_TITLE_MAX_LENGTH}
        defaultValue={reply?.title}
        description={t('titleHint')}
        autoComplete="off"
        required
      />
      <MarkdownField
        label={t('bodyLabel')}
        name="body"
        rows={8}
        maxLength={REQUEST_TEXT_MAX_LENGTH}
        defaultValue={reply?.body}
        description={t('bodyHint')}
        placeholders
        required
      />
    </>
  );

  if (!reply) {
    return (
      <ActionDialog
        action={addSavedReplyAction}
        fields={{ shared: shared ? 'yes' : '' }}
        triggerLabel={t('add')}
        title={t('addTitle', { kind })}
        description={t('addDescription', { kind })}
        confirmLabel={t('addConfirm')}
        tone="primary"
        size="wide"
      >
        {fields}
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      action={updateSavedReplyAction}
      fields={{ reply: reply.id, shared: shared ? 'yes' : '' }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { title: reply.title })}
      title={t('editTitle', { title: reply.title })}
      description={t('editDescription', { kind })}
      confirmLabel={t('save')}
      tone="primary"
      size="wide"
    >
      {fields}
    </ActionDialog>
  );
}
