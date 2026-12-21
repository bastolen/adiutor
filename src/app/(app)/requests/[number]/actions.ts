/**
 * @file Server actions for a request's page: replying, adding an internal
 * note, changing the status, changing the details, changing its custom
 * fields, changing who it's assigned to, changing its tags, editing a text,
 * removing an attachment, subscribing to it, logging, correcting and removing
 * time on it, saving how the reader reads its activity, and deleting it or an
 * earlier version of a text for good. The services check who may do what; these read the
 * form, refresh the page and word the confirmation in the request's language
 * (`requests.reply`, `requests.note`, `requests.saved`, `requests.time`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field, { checkboxChanges, fieldValues } from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import {
  addNote,
  answerSolution,
  changeAssignees,
  changeRequestFields,
  changeRequestStatus,
  changeRequestTags,
  changeSubscribers,
  changeTime,
  deleteRequest,
  deleteRequestTextVersion,
  editReply,
  type FieldValueChange,
  editRequestDescription,
  linkRequests,
  mergeRequest,
  rateRequest,
  logTime,
  removeAttachment,
  removeTime,
  replyToRequest,
  setActivityView,
  subscribe,
  unlinkRequests,
  unsubscribe,
  updateRequestDetails,
} from '@/server/requests';

import confirmFirstIfNeeded from '../../_people/confirm-grant';
import { sentFields } from '../../_requests/field-form';
import refreshOnConflict from '../../refresh-on-conflict';

/**
 * Replies to a request. The staff's second button sends `status` with it, to
 * wait for the company's answer.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `body`, optionally `status`, and an
 *   `attachment` for each file sent with it.
 * @returns A confirmation, or why it failed.
 */
export async function replyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const asked = field(formData, 'status');
    await replyToRequest(appContext, actor, {
      request: field(formData, 'request'),
      body: field(formData, 'body'),
      status: asked,
      attachments: fieldValues(formData, 'attachment'),
    });
    refresh();
    const t = await getTranslations('requests.reply');
    return { ok: true, message: asked === 'proposed' ? t('solutionSent') : t('sent') };
  });
}

/**
 * Adds an internal note to a request, which only the staff read.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number) and `body`, and an `attachment` for each file
 *   sent with it.
 * @returns A confirmation, or why it failed.
 */
export async function noteAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addNote(appContext, actor, {
      request: field(formData, 'request'),
      body: field(formData, 'body'),
      attachments: fieldValues(formData, 'attachment'),
    });
    refresh();
    const t = await getTranslations('requests.note');
    return { ok: true, message: t('added') };
  });
}

/**
 * Approves or denies the solution a request waits on, from the company's
 * buttons; a denial may say what's still wrong.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `answer` and, for a denial, `body`.
 * @returns A confirmation, or why it failed.
 */
export async function answerSolutionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const answer = field(formData, 'answer');
    await answerSolution(appContext, actor, {
      request: field(formData, 'request'),
      answer,
      body: field(formData, 'body'),
    });
    refresh();
    const t = await getTranslations('requests.solution');
    return { ok: true, message: answer === 'approve' ? t('approved') : t('denied') };
  });
}

/**
 * Changes a request's status: what the staff pick, or done, cancelled or
 * open again from the company's buttons. Both send the status the page showed (`from`), so a
 * change that a colleague's came before is refused: the page is refreshed all the same, and then
 * shows the request as it is.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `status` and `from` (the status the page showed).
 * @returns A confirmation that says what happened, or why it failed.
 */
export async function changeStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { reopened, status } = await refreshOnConflict(
      changeRequestStatus(appContext, actor, {
        request: field(formData, 'request'),
        status: field(formData, 'status'),
        from: field(formData, 'from'),
      }),
    );
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('status', { change: reopened ? 'reopened' : status }) };
  });
}

/**
 * Changes a request's title, type and priority: the ones the form changed
 * from what it started with (`was_title`, `was_type`, `was_priority`), so a
 * detail its editor left alone keeps what a colleague gave it meanwhile.
 *
 * When a colleague changed the same detail meanwhile, nothing is saved and
 * the page is refreshed all the same: it then shows the request as it is,
 * and the dialog starts from that the next time it's opened, instead of
 * running into the same refusal again.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `title`, `type` and `priority`, and the
 *   values the form started from: `was_title`, `was_type` and `was_priority`.
 * @returns A confirmation, or why it failed.
 */
export async function updateDetailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      updateRequestDetails(appContext, actor, {
        request: field(formData, 'request'),
        title: field(formData, 'title'),
        type: field(formData, 'type'),
        priority: field(formData, 'priority'),
        was: {
          title: field(formData, 'was_title'),
          type: field(formData, 'was_type'),
          priority: field(formData, 'was_priority'),
        },
      }),
    );
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('details', { changed }) };
  });
}

/**
 * Changes a request's custom fields (decision 0078) from the Edit fields
 * dialog. It sends every field it shows: what was filled in
 * (`field.<key>`) and the value the field started from (`was.<key>`), so
 * only what its editor changed is saved, and a field a colleague changed
 * meanwhile is refused (the page is refreshed all the same, and then shows
 * it as it is).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `request` (its number), and per field `was.<key>` and `field.<key>`
 *   (several times for a choice of several; none when nothing is chosen).
 * @returns A confirmation, or why it failed.
 */
export async function changeFieldsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { filled, was } = sentFields(formData);
    // Own properties only (`fromEntries`): a key such as `__proto__` stays a key the service refuses.
    const values = Object.fromEntries(
      [...was].map(([key, started]): [string, FieldValueChange] => [
        key,
        { was: started, to: filled.get(key) ?? null },
      ]),
    );
    const { changed } = await refreshOnConflict(
      changeRequestFields(appContext, actor, { request: field(formData, 'request'), values }),
    );
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('fields', { changed }) };
  });
}

/**
 * Changes who a request is assigned to: the people to add (`add`, as
 * "Assign to me" sends it), and what the dialog's checkboxes changed. The
 * dialog sends who's ticked (`assignee`) and who was assigned when it
 * opened (`was_assignee`), so only what its editor changed is saved: someone
 * a colleague assigned or removed meanwhile, whom the editor left alone,
 * stays as the colleague left them.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `request` (its number), and any of `add`, `assignee` and
 *   `was_assignee`, each a user ID and sent once per person.
 * @returns A confirmation, or why it failed.
 */
export async function changeAssigneesAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { add, remove } = checkboxChanges(formData, 'assignee');
    const { added, removed } = await changeAssignees(appContext, actor, {
      request: field(formData, 'request'),
      add: [...fieldValues(formData, 'add'), ...add],
      remove,
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('assignees', { changed: added + removed }) };
  });
}

/**
 * Changes a request's tags (decision 0073). The dialog sends the tags
 * chosen (`tag`) and those the request had when it opened (`was_tag`), so
 * only what its editor changed is saved: a tag a colleague added or removed
 * meanwhile, which the editor left alone, stays as the colleague left it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `request` (its number), and any of `tag` and `was_tag`, each a tag's
 *   key and sent once per tag.
 * @returns A confirmation, or why it failed.
 */
export async function changeTagsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { added, removed } = await changeRequestTags(appContext, actor, {
      request: field(formData, 'request'),
      ...checkboxChanges(formData, 'tag'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('tags', { changed: added + removed }) };
  });
}

/**
 * Links a request to another as related (decision 0077), or removes their
 * link. Only the staff who work on requests do it, and only the staff see it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `other` (the other request's number, as
 *   typed, with or without the prefix) and `link` (`no` to remove the link; anything else links).
 * @returns A confirmation, or why it failed.
 */
export async function changeLinkAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const unlink = field(formData, 'link') === 'no';
    const input = { request: field(formData, 'request'), other: field(formData, 'other') };
    const { changed } = await (unlink ? unlinkRequests : linkRequests)(appContext, actor, input);
    refresh();
    const t = await getTranslations('requests.saved');
    return {
      ok: true,
      message: t('link', {
        change: unlink ? 'unlinked' : 'linked',
        changed: changed ? 'yes' : 'no',
      }),
    };
  });
}

/**
 * Merges a request, as a duplicate, into the request it repeats (decision
 * 0077): it's cancelled with a pointer to that one, and its people are
 * subscribed to that one.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number) and `into` (the original's number, as typed,
 *   with or without the prefix).
 * @returns A confirmation, or why it failed.
 */
export async function mergeRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await mergeRequest(appContext, actor, {
      request: field(formData, 'request'),
      into: field(formData, 'into'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('merged') };
  });
}

/**
 * Rates a done request, or changes its rating (decision 0079).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `stars` (1 to 5) and `comment` (may be empty).
 * @returns A confirmation, or why it failed.
 */
export async function rateRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await rateRequest(appContext, actor, {
      request: field(formData, 'request'),
      stars: Number(field(formData, 'stars')),
      comment: field(formData, 'comment'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('rating', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Logs time worked on a request (decision 0066).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `day` (`YYYY-MM-DD`), `hours`, `minutes`,
 *   `description`, `counts` and `shown` (`yes` when ticked) and, for staff Admins and Managers,
 *   `worker` (a user ID).
 * @returns A confirmation, or why it failed.
 */
export async function logTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await logTime(appContext, actor, {
      request: field(formData, 'request'),
      worker: field(formData, 'worker'),
      day: field(formData, 'day'),
      hours: field(formData, 'hours'),
      minutes: field(formData, 'minutes'),
      description: field(formData, 'description'),
      counts: field(formData, 'counts') === 'yes',
      shown: field(formData, 'shown') === 'yes',
    });
    refresh();
    const t = await getTranslations('requests.time');
    return { ok: true, message: t('logged') };
  });
}

/**
 * Reads the version a form sends back: anything that isn't one can't match,
 * so the change is refused as made meanwhile.
 *
 * @param formData - The form's fields.
 * @returns The version, or `-1`.
 */
function sentVersion(formData: FormData): number {
  const version = Number(field(formData, 'version'));
  return Number.isSafeInteger(version) ? version : -1;
}

/**
 * Corrects logged time (decision 0066). When it was changed or removed
 * meanwhile, nothing is saved and the page is refreshed all the same, so it
 * shows the time as it is; the dialog keeps the version it opened with, so
 * its refusal says to close it (`errors.time.changedInDialog`).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `time` (its ID), `version`, `day`, `hours`,
 *   `minutes`, `description`, `counts` and `shown` (`yes` when ticked) and, for staff Admins and
 *   Managers, `worker` (a user ID, or `keep` to keep who worked it).
 * @returns A confirmation, or why it failed.
 */
export async function changeTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      changeTime(appContext, actor, {
        request: field(formData, 'request'),
        time: field(formData, 'time'),
        version: sentVersion(formData),
        worker: field(formData, 'worker'),
        day: field(formData, 'day'),
        hours: field(formData, 'hours'),
        minutes: field(formData, 'minutes'),
        description: field(formData, 'description'),
        counts: field(formData, 'counts') === 'yes',
        shown: field(formData, 'shown') === 'yes',
      }),
      'errors.time.changedInDialog',
    );
    refresh();
    const t = await getTranslations('requests.time');
    return { ok: true, message: t('changedDone', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Removes logged time (decision 0066). When it was changed or removed
 * meanwhile, nothing is removed and the page is refreshed all the same.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `time` (its ID) and `version`.
 * @returns A confirmation, or why it failed.
 */
export async function removeTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await refreshOnConflict(
      removeTime(appContext, actor, {
        request: field(formData, 'request'),
        time: field(formData, 'time'),
        version: sentVersion(formData),
      }),
    );
    refresh();
    const t = await getTranslations('requests.time');
    return { ok: true, message: t('removed') };
  });
}

/**
 * Edits a request's description, or a reply (`entry`). The form sends how
 * many times the text had been edited when it opened (`edits`), so an edit
 * someone made meanwhile isn't overwritten: then nothing is saved, and the
 * page is refreshed all the same, so it shows the text as it is.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `entry` (a reply's ID; empty for the
 *   description), `text`, `edits`, and an `attachment` for each file added with the edit.
 * @returns A confirmation (which says how many files were added), or why it failed.
 */
export async function editTextAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const entry = field(formData, 'entry');
    const counted = Number(field(formData, 'edits'));
    const input = {
      request: field(formData, 'request'),
      text: field(formData, 'text'),
      // A count that isn't one can't match: the edit is refused as made meanwhile.
      edits: Number.isSafeInteger(counted) ? counted : -1,
      attachments: fieldValues(formData, 'attachment'),
    };
    const { changed, attached } = await refreshOnConflict(
      entry
        ? editReply(appContext, actor, { ...input, entry })
        : editRequestDescription(appContext, actor, input),
    );
    refresh();
    const t = await getTranslations('requests.saved');
    return {
      ok: true,
      message: t('text', { changed: changed ? 'yes' : 'no', files: attached }),
    };
  });
}

/**
 * Removes a file attached to one of a request's texts (the staff who work on
 * requests).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number) and `attachment` (the file's ID).
 * @returns A confirmation that names the file, or why it failed.
 */
export async function removeAttachmentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await removeAttachment(appContext, actor, {
      request: field(formData, 'request'),
      attachment: field(formData, 'attachment'),
    });
    refresh();
    const t = await getTranslations('attachments');
    return { ok: true, message: t('removedDone', { name }) };
  });
}

/**
 * Subscribes the actor to a request, or unsubscribes them: the one button
 * under a request's subscribers sends `subscribe` with `yes` to follow it,
 * and with anything else to stop.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number) and `subscribe`.
 * @returns A confirmation that says which it was, or why it failed.
 */
export async function changeSubscriptionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const input = { request: field(formData, 'request') };
    const subscribing = field(formData, 'subscribe') === 'yes';
    if (subscribing) {
      await subscribe(appContext, actor, input);
    } else {
      await unsubscribe(appContext, actor, input);
    }
    refresh();
    const t = await getTranslations('requests.saved');
    return {
      ok: true,
      message: t('subscription', { change: subscribing ? 'subscribed' : 'unsubscribed' }),
    };
  });
}

/**
 * Changes who is subscribed to a request, from the dialog's checkboxes. It
 * sends who's ticked (`subscriber`) and who was subscribed when it opened
 * (`was_subscriber`), so only what its editor changed is saved: someone who
 * subscribed or unsubscribed meanwhile, whom the editor left alone, stays as
 * they are.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `request` (its number), and `subscriber` and `was_subscriber`, each
 *   a person's key (as the dialog got it) and sent once per person.
 * @returns A confirmation, or why it failed.
 */
export async function changeSubscribersAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { added, removed } = await changeSubscribers(appContext, actor, {
      request: field(formData, 'request'),
      ...checkboxChanges(formData, 'subscriber'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return { ok: true, message: t('subscribers', { changed: added + removed }) };
  });
}

/**
 * Saves how the reader reads a request's activity, from the menus on its
 * page: its order, the groups it shows, or both. It's saved with their
 * account, so it holds on every request. The page is refreshed so the
 * activity shows that way at once; there's no confirmation, since the
 * activity changing is one.
 *
 * @param view - What the menus chose: `order` and/or `groups` (`null` for everything).
 * @param view.order - The order, `oldest` or `newest`.
 * @param view.groups - The groups shown, or `null` for everything.
 * @returns Success without a message, or why it failed.
 */
export async function saveActivityViewAction(view: {
  order?: string;
  groups?: readonly string[] | null;
}): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await setActivityView(appContext, actor, view);
    refresh();
    return { ok: true };
  });
}

/**
 * Deletes one earlier version of a text on the request for good
 * (`deleteRequestTextVersion`). Without a recent confirmation, it sends the
 * staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `version` (its ID) and `returnTo`.
 * @returns A confirmation, or why it failed.
 */
export async function deleteVersionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const request = field(formData, 'request');
    await confirmFirstIfNeeded(formData, `/requests/${encodeURIComponent(request)}`, () =>
      refreshOnConflict(
        deleteRequestTextVersion(appContext, actor, {
          request,
          version: field(formData, 'version'),
        }),
      ),
    );
    refresh();
    const t = await getTranslations('requests.edit');
    return { ok: true, message: t('versionDeletedNow') };
  });
}

/**
 * Deletes the request for good (`deleteRequest`). Its page is gone with it,
 * so the dialog loads the requests list afresh (`loadOnSuccess`). Without a
 * recent confirmation, it sends the staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (its number), `confirmNumber` and `returnTo`.
 * @returns A confirmation, for the list to show, or why it failed.
 */
export async function deleteRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const request = field(formData, 'request');
    await confirmFirstIfNeeded(formData, `/requests/${encodeURIComponent(request)}`, () =>
      deleteRequest(appContext, actor, {
        request,
        confirmNumber: field(formData, 'confirmNumber'),
      }),
    );
    const t = await getTranslations('requests.deletion');
    return { ok: true, message: t('done') };
  });
}
