/**
 * @file The guided setup's server check (decision 0097): how the address,
 * the background jobs, the visitor's IP address, the mail server and the
 * file storage are now. It only reads, so opening the page changes nothing:
 * no email is sent and no file is written. What each state means for the
 * page is in `src/lib/setup/checks.ts`.
 */
import { env } from '@/lib/env';
import isLocalHostname, { isSecureOrLocalUrl } from '@/lib/local-host';
import { describeIpAddress } from '@/lib/request/ip-address';
import type { AddressState, ServerChecks } from '@/lib/setup';
import type { StorageEnvironment } from '@/lib/storage';

import { assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { isPrivateAddress } from '../private-networks';
import { readSettings } from '../settings';
import { getSmtpSettings, type SmtpEnvironment } from '../smtp';
import { type AttachmentSettings, getAttachmentSettings } from '../storage';
import { isTickLate, readLastTick } from '../tick-record';

/** What of the server's environment the check reads. */
export type SetupEnvironment = SmtpEnvironment & StorageEnvironment;

/**
 * How long a new installation waits for its first tick before that needs
 * attention, in minutes: twice the 5 minutes the guide has cron services use.
 */
export const FIRST_TICK_MINUTES = 10;

/**
 * How the address the server is set to is.
 *
 * @param url - The address (`BETTER_AUTH_URL`).
 * @returns Its state.
 */
function addressStateOf(url: URL): AddressState {
  if (isLocalHostname(url.hostname)) {
    return 'local';
  }
  return isSecureOrLocalUrl(url) ? 'secure' : 'insecure';
}

/**
 * How the background jobs are.
 *
 * @param lastTickAt - When the last tick started, if one did.
 * @param setUpAt - When the first Admin's account was made.
 * @param now - The moment to compare with.
 * @returns Their state.
 */
function jobsStateOf(
  lastTickAt: Date | null,
  setUpAt: Date | null,
  now: Date,
): ServerChecks['jobs']['state'] {
  if (lastTickAt) {
    return isTickLate(lastTickAt, now) ? 'late' : 'fine';
  }
  const isNew = setUpAt !== null && now.getTime() - setUpAt.getTime() < FIRST_TICK_MINUTES * 60_000;
  return isNew ? 'waiting' : 'never';
}

/**
 * How the server sees the visitor. On this computer there's nothing to
 * compare: every address is a private one there.
 *
 * @param ip - The visitor's IP address, as the server reads it.
 * @param isLocal - Whether the server's own address is on this computer.
 * @returns The state, with the address when it's one to show.
 */
function ipCheckOf(ip: string | null, isLocal: boolean): ServerChecks['ip'] {
  if (isLocal && (ip === null || isPrivateAddress(ip))) {
    return { state: 'local', address: '' };
  }
  const { kind, address } = describeIpAddress(ip);
  if (ip === null || kind === 'unknown') {
    return { state: 'unknown', address: '' };
  }
  if (isPrivateAddress(ip)) {
    // Its own loopback address has no short form (`describeIpAddress`), so it's shown as it is.
    return { state: 'private', address: address || ip };
  }
  return { state: ip.includes(':') ? 'network' : 'address', address };
}

/**
 * How the file storage is.
 *
 * @param settings - The attachments' settings.
 * @returns Its state, and where files are kept.
 */
function storageCheckOf(settings: AttachmentSettings): ServerChecks['storage'] {
  const { storage, storageSetUp, enabled } = settings;
  const { view } = storage;
  if (view === null) {
    return { state: storage.source === 'environment' ? 'off' : 'missing', view };
  }
  if (storageSetUp === null) {
    return { state: 'unreachable', view };
  }
  if (!storageSetUp) {
    return { state: 'notSetUp', view };
  }
  return { state: enabled.value ? 'fine' : 'fineButOff', view };
}

/**
 * Reads how the server is now.
 *
 * @param ctx - Service context; `requestInfo` gives the visitor's own IP
 *   address, which is only shown to them, and never stored or logged here.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The server's environment.
 * @returns How each part is.
 * @throws {ServiceError} `forbidden`.
 */
export async function readServerChecks(
  ctx: ServiceContext,
  actor: Actor,
  environment: SetupEnvironment = env,
): Promise<ServerChecks> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const url = new URL(ctx.baseUrl);
  const [settings, lastTickAt, smtp, attachments, requestInfo] = await Promise.all([
    readSettings(ctx.db, ['setup.completed_at']),
    readLastTick(ctx.db),
    getSmtpSettings(ctx, actor, environment),
    getAttachmentSettings(ctx, actor, environment),
    ctx.requestInfo?.() ?? null,
  ]);
  const checkedAt = new Date();
  const { view: server, source } = smtp.server;
  return {
    address: { state: addressStateOf(url), origin: url.origin },
    jobs: { state: jobsStateOf(lastTickAt, settings['setup.completed_at'], checkedAt), lastTickAt },
    ip: ipCheckOf(requestInfo?.ip ?? null, isLocalHostname(url.hostname)),
    mail: server
      ? { state: 'fine', host: server.host, from: smtp.senderInUse }
      : { state: source === 'environment' ? 'unreadable' : 'missing', host: '', from: '' },
    storage: storageCheckOf(attachments),
    checkedAt,
  };
}
