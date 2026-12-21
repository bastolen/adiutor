/**
 * @file Server actions of the setup's last step: checking the server again,
 * the test email, and finishing the setup.
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import { SETUP_DONE_PATH } from '@/lib/setup';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor, requireGlobalPermission } from '@/server/authz';
import { finishSetup } from '@/server/setup';
import { sendTestEmail } from '@/server/smtp';

/**
 * Reads everything on the page afresh.
 *
 * @returns That it did.
 */
export async function checkAgainAction(): Promise<ActionResult> {
  return runAction(async () => {
    await requireGlobalPermission('staff:manage');
    const t = await getTranslations('setup.checks');
    refresh();
    return { ok: true, message: t('checkedAgain') };
  });
}

/**
 * Sends a test email to the staff Admin's own address, through the mail
 * server in use.
 *
 * @returns Where it went, or why it failed.
 */
export async function sendTestEmailAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { to } = await sendTestEmail(appContext, actor);
    const t = await getTranslations('setup.checks.mail');
    return { ok: true, message: t('sent', { address: to }) };
  });
}

/**
 * Finishes the setup and goes to the page that says so. It refreshes before
 * it redirects, so the list of steps beside the page, and a dashboard kept
 * alive, know.
 *
 * @returns Why it failed; otherwise the browser is sent on.
 */
export async function finishSetupAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await finishSetup(appContext, actor);
    refresh();
    redirect(SETUP_DONE_PATH);
  });
}
