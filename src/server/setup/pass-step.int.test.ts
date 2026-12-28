/**
 * @file Integration tests for leaving the guided setup's steps that can be
 * skipped: what counts as set in each step, through the services that set
 * it, and what's stored when a step is left.
 */
import { describe, expect, it, onTestFinished } from 'vitest';

import { brandImage, company, oauthApp } from '@/db/schema';
import { env } from '@/lib/env';
import { OPTIONAL_STEP_KEYS, type OptionalStepKey, type SetupGuide } from '@/lib/setup';
import { environmentCredentials } from '@/lib/sign-in/providers';

import {
  atTheSameMoment,
  createCompany,
  createUser,
  saveSettings,
  setUpIncomingMail,
  setupTestContext,
  staffActor,
  storeField,
  storeTag,
  storeWebhook,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { setApiEnabled } from '../api';
import { addApp, removeApp } from '../oauth';
import { inviteByEmail, listPendingInvitations, revokeInvitation } from '../people/invitations';
import { createInviteLink } from '../people/invite-links';
import { addRequestType, addSavedReply, archiveRequestType, listRequestTypes } from '../requests';
import { updateSetting } from '../settings';
import { addClosedDay, addSla, setBusinessHours } from '../slas';
import { readSetupGuide } from './guide';
import passSetupStep from './pass-step';
import isSetupStepSet from './step-contents';

const { ctx, db } = setupTestContext();

/** A guided setup whose required steps are done. */
const BASICS_DONE: SetupGuide = { steps: { basics: 'done' }, finishedAt: null };

/**
 * A staff Admin with the setup's required steps done, and no provider in the
 * environment (the integration tests, and maybe this machine, have some).
 *
 * @returns The Admin.
 */
async function admin(): Promise<Actor> {
  // `setupTestContext` puts them back before the next test.
  Object.assign(environmentCredentials, { github: null, google: null, microsoft: null });
  await saveSettings(db, { 'setup.guide': BASICS_DONE });
  const actor = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
  // As right after their first sign-in, which giving someone access needs.
  return { ...actor, mfaConfirmedUntil: new Date(Date.now() + 60_000), signedInAt: new Date() };
}

/**
 * Registers an app others can connect with.
 *
 * @param actor - The staff Admin.
 * @returns The app and its secret.
 */
function registerApp(actor: Actor) {
  return addApp(ctx, actor, {
    name: 'Adiutor Tests app',
    kind: 'public',
    scopes: ['read'],
    redirectUris: ['https://app.adiutor.test/callback'],
  });
}

// Per step, each way to have something in it set.
const WAYS: [OptionalStepKey, string, (actor: Actor) => Promise<unknown>][] = [
  [
    'email',
    'a mail server',
    () =>
      saveSettings(db, {
        'email.smtp': {
          host: 'smtp.adiutor.test',
          port: 587,
          security: 'starttls',
          username: null,
          password: null,
          from: { name: null, address: 'support@adiutor.test' },
        },
      }),
  ],
  ['email', 'incoming mail', () => setUpIncomingMail(db)],
  [
    'email',
    'a sign-in provider',
    () =>
      saveSettings(db, {
        'sign_in.google': { clientId: 'client', clientSecret: 'not-encrypted' },
      }),
  ],
  [
    'email',
    'a sign-in provider with a directory',
    () =>
      saveSettings(db, {
        'sign_in.microsoft': {
          clientId: 'client',
          clientSecret: 'not-encrypted',
          directory: { id: '00000000-aaaa-4bbb-8ccc-000000000001', only: false },
        },
      }),
  ],
  ['branding', 'a colour', () => saveSettings(db, { 'brand.accent': '#0e5655' })],
  ['branding', 'a dark accent', () => saveSettings(db, { 'brand.accent_dark': '#25df87' })],
  ['branding', 'a tint', () => saveSettings(db, { 'brand.tint': '#0f0f2d' })],
  ['branding', 'one mode', () => saveSettings(db, { 'brand.forced_theme': 'dark' })],
  [
    'branding',
    'a logo',
    () =>
      db
        .insert(brandImage)
        .values({ kind: 'logo', content: new Uint8Array([1]), width: 1, height: 1 }),
  ],
  ['requests', 'a prefix', () => saveSettings(db, { 'requests.prefix': 'HELP' })],
  ['requests', 'logged time', () => saveSettings(db, { 'hours.enabled': true })],
  [
    'requests',
    'the type of requests raised by email',
    () => saveSettings(db, { 'requests.email_type': 'new_feature' }),
  ],
  ['requests', 'how time is rounded', () => saveSettings(db, { 'hours.rounding': 15 })],
  ['requests', 'when reserved hours are low', () => saveSettings(db, { 'hours.low_minutes': 60 })],
  [
    'requests',
    'an email about reserved hours off',
    () => saveSettings(db, { 'hours.email_added': false }),
  ],
  ['requests', 'attaching files', () => saveSettings(db, { 'attachments.enabled': true })],
  ['requests', 'the largest file', () => saveSettings(db, { 'attachments.max_file_mb': 5 })],
  ['requests', 'ratings', () => saveSettings(db, { 'ratings.enabled': true })],
  ['requests', 'projects', () => saveSettings(db, { 'projects.enabled': true })],
  [
    'requests',
    'a storage',
    () => saveSettings(db, { 'attachments.storage': { driver: 'local', dir: '/data' } }),
  ],
  [
    'extras',
    'a request type',
    (actor) =>
      addRequestType(ctx, actor, {
        name: 'Printers',
        description: 'A printer acts up.',
        startingPriority: 'normal',
      }),
  ],
  [
    'extras',
    'an archived built-in type',
    async (actor) => {
      const [first] = await listRequestTypes(ctx, actor);
      await archiveRequestType(ctx, actor, { type: first?.key ?? '' });
    },
  ],
  ['extras', 'a field', () => storeField(db)],
  ['extras', 'a tag', () => storeTag(db)],
  [
    'extras',
    'a shared reply',
    (actor) => addSavedReply(ctx, actor, { shared: true, title: 'Welcome', body: 'Hi' }),
  ],
  ['extras', 'an SLA', (actor) => addSla(ctx, actor, { name: 'Gold', times: [] })],
  [
    'extras',
    'business hours',
    (actor) =>
      setBusinessHours(ctx, actor, { opensAt: '08:00', closesAt: '16:00', workingDays: ['1'] }),
  ],
  [
    'extras',
    'a closed day',
    (actor) => addClosedDay(ctx, actor, { day: '2026-12-26', name: 'Boxing Day' }),
  ],
  ['extras', 'a webhook', () => storeWebhook(db)],
  ['extras', 'an app', registerApp],
  ['extras', 'the API', (actor) => setApiEnabled(ctx, actor, true)],
  [
    'people',
    'an invitation',
    (actor) =>
      inviteByEmail(ctx, actor, {
        companyId: null,
        email: 'sam@adiutor.test',
        role: 'support',
      }),
  ],
  [
    'people',
    'an invite link',
    (actor) => createInviteLink(ctx, actor, { companyId: null, role: 'support', validDays: 1 }),
  ],
  ['people', 'another staff member', () => staffActor(db, 'support', 'sam@adiutor.test')],
  ['people', 'a company', () => createCompany(db)],
];

describe('isSetupStepSet', () => {
  it('finds nothing set in any step of a new installation', async () => {
    const actor = await admin();
    for (const step of OPTIONAL_STEP_KEYS) {
      // eslint-disable-next-line no-await-in-loop -- One at a time, so a failure names its step.
      expect([step, await isSetupStepSet(ctx, actor, step)]).toEqual([step, false]);
    }
  });

  it.each(WAYS)('counts %s as set with %s, and no other step', async (step, _what, set) => {
    const actor = await admin();
    await set(actor);
    const found: OptionalStepKey[] = [];
    for (const key of OPTIONAL_STEP_KEYS) {
      // eslint-disable-next-line no-await-in-loop -- One at a time, on the test's one connection.
      if (await isSetupStepSet(ctx, actor, key)) {
        found.push(key);
      }
    }
    expect(found).toEqual([step]);
  });

  it("counts neither someone's own reply, a removed app or a company's, someone without a role, nor a revoked invitation", async () => {
    const actor = await admin();
    await addSavedReply(ctx, actor, { title: 'Thanks', body: 'Hi' });
    const { app } = await registerApp(actor);
    await removeApp(ctx, actor, app.id);
    // A company's own app is its Admins' doing, and the step doesn't show it.
    const own = await createCompany(db);
    await addApp(
      ctx,
      actor,
      {
        name: 'Adiutor Tests own app',
        kind: 'public',
        scopes: ['read'],
        redirectUris: ['https://app.adiutor.test/callback'],
      },
      own.id,
    );
    await expect(db.$count(oauthApp)).resolves.toBe(2);
    await createUser(db, 'pat@adiutor.test');
    await inviteByEmail(ctx, actor, {
      companyId: null,
      email: 'sam@adiutor.test',
      role: 'support',
    });
    const { items } = await listPendingInvitations(ctx, actor, null);
    await revokeInvitation(ctx, actor, { companyId: null, invitationId: items[0]?.id ?? '' });

    await expect(isSetupStepSet(ctx, actor, 'extras')).resolves.toBe(false);
    await db.delete(company);
    await expect(isSetupStepSet(ctx, actor, 'people')).resolves.toBe(false);
  });

  it("doesn't count what the server's environment sets", async () => {
    const actor = await admin();
    const provider = { clientId: 'client', clientSecret: 'secret' };
    Object.assign(environmentCredentials, {
      github: provider,
      google: provider,
      microsoft: provider,
    });
    const before = { ...env };
    onTestFinished(() => {
      Object.keys(env).forEach((key) => Reflect.deleteProperty(env, key));
      Object.assign(env, before);
    });
    Object.assign(env, {
      SMTP_URL: 'smtp://smtp.adiutor.test:587',
      IMAP_URL: 'imaps://replies:secret@imap.adiutor.test',
      EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
      ATTACHMENTS_STORAGE: 'local',
      ATTACHMENTS_DIR: '/data',
    });

    await expect(isSetupStepSet(ctx, actor, 'email')).resolves.toBe(false);
    await expect(isSetupStepSet(ctx, actor, 'requests')).resolves.toBe(false);
  });
});

describe('passSetupStep', () => {
  it('stores a step as done when its defaults are kept', async () => {
    const actor = await admin();

    await expect(passSetupStep(ctx, actor, 'branding', 'done')).resolves.toBe('done');
    await expect(readSetupGuide(db)).resolves.toEqual({
      steps: { basics: 'done', branding: 'done' },
      finishedAt: null,
    });
  });

  it('stores a skipped step as skipped, and as done once something in it is set', async () => {
    const actor = await admin();

    await expect(passSetupStep(ctx, actor, 'branding', 'skipped')).resolves.toBe('skipped');
    await expect(readSetupGuide(db)).resolves.toEqual({
      steps: { basics: 'done', branding: 'skipped' },
      finishedAt: null,
    });

    await saveSettings(db, { 'brand.accent': '#0e5655' });
    await expect(passSetupStep(ctx, actor, 'branding', 'skipped')).resolves.toBe('done');
    await expect(readSetupGuide(db)).resolves.toEqual({
      steps: { basics: 'done', branding: 'done' },
      finishedAt: null,
    });
  });

  it('keeps both steps when two Admins leave one each at the same moment', async () => {
    const actor = await admin();
    const { second } = await atTheSameMoment(
      db,
      (tx) =>
        updateSetting(tx, 'setup.guide', (guide) => ({
          ...guide,
          steps: { ...guide.steps, email: 'done' },
        })),
      () => passSetupStep(ctx, actor, 'extras', 'skipped'),
    );
    expect(second).toEqual({ status: 'fulfilled', value: 'skipped' });
    await expect(readSetupGuide(db)).resolves.toEqual({
      steps: { basics: 'done', email: 'done', extras: 'skipped' },
      finishedAt: null,
    });
  });

  it('stores nothing on an installation without a guided setup', async () => {
    const actor = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    await passSetupStep(ctx, actor, 'branding', 'done');
    await expect(readSetupGuide(db)).resolves.toBeNull();
  });
});
