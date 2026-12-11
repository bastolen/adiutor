/**
 * @file Server actions of the Incoming mail card on Settings' Integrations
 * tab: saving the mailbox emailed replies are read from, once it's tried,
 * which needs a recent confirmation first (to the step-up page and back to
 * the card), and turning replies by email off.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { removeIncomingMailSettings, saveIncomingMailSettings } from '@/server/incoming-mail';

import confirmFirstIfNeeded from '../../../_people/confirm-grant';

/**
 * The mailbox's fields as the form sent them.
 *
 * @param formData - The form.
 * @returns The fields, as text.
 */
function mailboxFields(formData: FormData) {
  return {
    host: field(formData, 'host'),
    port: field(formData, 'port'),
    security: field(formData, 'security'),
    username: field(formData, 'username'),
    password: field(formData, 'password'),
    replyAddress: field(formData, 'replyAddress'),
  };
}

/**
 * Tries the mailbox (a login that also creates the folder mails move to) and
 * saves it. Without a recent confirmation, the staff Admin is sent to confirm
 * first and back to the card.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The mailbox's fields.
 * @returns A confirmation, or why it failed.
 */
export async function saveIncomingMailAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await confirmFirstIfNeeded(formData, '/admin/settings/integrations#incoming-mail', () =>
      saveIncomingMailSettings(appContext, actor, mailboxFields(formData)),
    );
    refresh();
    const t = await getTranslations('admin.settings.email.incoming');
    return { ok: true, message: t('saved') };
  });
}

/**
 * Turns replies by email off: the saved mailbox goes.
 *
 * @returns A confirmation, or why it failed.
 */
export async function turnOffIncomingMailAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await removeIncomingMailSettings(appContext, actor);
    refresh();
    const t = await getTranslations('admin.settings.email.incoming.turnOff');
    return { ok: true, message: t('done') };
  });
}
