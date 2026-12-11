/**
 * @file Server actions for saved replies (decision 0074): adding, changing
 * and removing one, a staff member's own (their account's Preferences tab,
 * and Save as a reply in a request's text) or a shared one (the Requests tab
 * of Settings). The services decide who may: a form that says `shared` is
 * refused to anyone but a staff Admin. It also lists the replies a request's
 * text can put in, with their placeholders filled in for it.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { SavedReplyOptions } from '@/components/ui/markdown/saved-replies-dialog';
import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { unknownPlaceholders } from '@/lib/requests';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  addSavedReply,
  listSavedRepliesFor,
  removeSavedReply,
  updateSavedReply,
} from '@/server/requests';

/**
 * The fields of a saved reply's form.
 *
 * @param formData - Fields `title`, `body` and `shared` (`yes` for a shared reply).
 * @returns The fields.
 */
function replyFields(formData: FormData) {
  return {
    title: field(formData, 'title'),
    body: field(formData, 'body'),
    shared: field(formData, 'shared') === 'yes',
  };
}

/**
 * The confirmation of a saved reply that was stored: with a word of warning
 * when its text has something written like a placeholder that isn't one,
 * which stays as it's written when the reply is put in.
 *
 * @param key - The confirmation's message.
 * @param body - The text as it was sent.
 * @returns The confirmation.
 */
async function confirmation(key: 'added' | 'saved', body: string): Promise<string> {
  const t = await getTranslations('requests.savedReplies');
  const unknown = unknownPlaceholders(body);
  return unknown.length === 0
    ? t(key)
    : t('storedWithUnknown', {
        action: key,
        count: unknown.length,
        placeholders: unknown.join(', '),
      });
}

/**
 * Adds a saved reply.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `title`, `body` and `shared` (`yes` for a shared reply).
 * @returns A confirmation, or why it failed.
 */
export async function addSavedReplyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const fields = replyFields(formData);
    await addSavedReply(appContext, actor, fields);
    refresh();
    return { ok: true, message: await confirmation('added', fields.body) };
  });
}

/**
 * Changes a saved reply's title and text.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `reply` (its ID), `title`, `body` and `shared` (`yes` for a shared
 *   reply).
 * @returns A confirmation, or why it failed.
 */
export async function updateSavedReplyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const fields = replyFields(formData);
    const { changed } = await updateSavedReply(appContext, actor, {
      reply: field(formData, 'reply'),
      ...fields,
    });
    refresh();
    if (!changed) {
      const t = await getTranslations('requests.savedReplies');
      return { ok: true, message: t('unchanged') };
    }
    return { ok: true, message: await confirmation('saved', fields.body) };
  });
}

/**
 * Removes a saved reply.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `reply` (its ID) and `shared` (`yes` for a shared reply).
 * @returns A confirmation, or why it failed.
 */
export async function removeSavedReplyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { title } = await removeSavedReply(appContext, actor, {
      reply: field(formData, 'reply'),
      shared: field(formData, 'shared') === 'yes',
    });
    refresh();
    const t = await getTranslations('requests.savedReplies');
    return { ok: true, message: t('removed', { title }) };
  });
}

/**
 * Lists the replies a request's text can put in (`listSavedRepliesFor`): the
 * staff member's own and the shared ones, with their placeholders filled in
 * for the request. A read, asked for each time the list opens.
 *
 * @param request - The request's number, as the browser sent it.
 * @returns The replies, or `null` for a request the viewer may not write in, like for one that
 *   doesn't exist, or anything else that went wrong.
 */
export async function savedReplyChoicesAction(request: unknown): Promise<SavedReplyOptions | null> {
  if (typeof request !== 'string') {
    return null;
  }
  const actor = await getActor();
  try {
    return await listSavedRepliesFor(appContext, actor, { request });
  } catch (error) {
    if (error instanceof ServiceError) {
      return null;
    }
    throw error;
  }
}

/**
 * Keeps the text being written as one of the staff member's own replies
 * (Save as a reply). It doesn't refresh the page: the text being written stays.
 *
 * @param title - Its title, as the browser sent it.
 * @param body - Its text, as the browser sent it.
 * @returns A confirmation, or why it failed.
 */
export async function saveOwnReplyAction(title: unknown, body: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const fields = {
      title: typeof title === 'string' ? title : '',
      body: typeof body === 'string' ? body : '',
      shared: false,
    };
    await addSavedReply(appContext, actor, fields);
    return { ok: true, message: await confirmation('added', fields.body) };
  });
}
