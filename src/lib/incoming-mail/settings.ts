/**
 * @file The mailbox Adiutor reads emailed replies from, and its rules, shared
 * by reading (`src/server/incoming-mail/`), the services and the Incoming
 * mail card of Settings' Integrations tab: how a connection is secured, what a
 * page may show (never the password), what a production server refuses, the
 * mailbox `IMAP_URL` names, and the kinds of failure a test login names. Pure:
 * free of zod and server code, so client components may import it.
 */
import isLocalHostname from '../local-host';
import { SMTP_FIELD_MAX_LENGTH } from '../smtp';

/**
 * How a connection to the mailbox is secured: TLS from the start (`tls`,
 * usually port 993), STARTTLS that must succeed (`starttls`, usually port
 * 143), or neither (`none`), which production allows only for a mailbox on
 * this computer.
 */
export const IMAP_SECURITIES = ['tls', 'starttls', 'none'] as const;

/** How a connection to the mailbox is secured ({@link IMAP_SECURITIES}). */
export type ImapSecurity = (typeof IMAP_SECURITIES)[number];

/** The usual port for each kind of security, used when the form leaves the port empty. */
export const DEFAULT_IMAP_PORTS: Readonly<Record<ImapSecurity, number>> = {
  tls: 993,
  starttls: 143,
  none: 143,
};

/** The longest host, username, password or reply address the mailbox's form takes. */
export const IMAP_FIELD_MAX_LENGTH = SMTP_FIELD_MAX_LENGTH;

/**
 * The folder every mail moves to once it's read, taken or not, which a test
 * login creates when it's missing. Mails are never deleted.
 */
export const PROCESSED_FOLDER = 'Processed';

/**
 * The mailbox emailed replies are read from, as Settings keeps it and
 * reading uses it. Where it's kept, the password is encrypted (`sealSecret` in
 * `src/server/`); reading gets it decrypted.
 */
export interface ImapConfig {
  /** The server's host name or address. */
  host: string;
  /** Its port. */
  port: number;
  /** How the connection is secured. */
  security: ImapSecurity;
  /** Who to sign in as. */
  username: string;
  /** The password. */
  password: string;
  /**
   * The address replies go to, e.g. `support@adiutor.dev`: each email about a
   * request is given its own variant of it (`support+<token>@adiutor.dev`),
   * which must reach this mailbox.
   */
  replyAddress: string;
}

/** A mailbox as a page may show it: never the password, only whether there is one. */
export type ImapView = Omit<ImapConfig, 'password'> & {
  /** Whether a password is saved. */
  hasPassword: boolean;
};

/**
 * A mailbox's settings without its password, for a page.
 *
 * @param config - The mailbox.
 * @returns What a page may show.
 */
export function imapView(config: ImapConfig): ImapView {
  const { password, ...rest } = config;
  return { ...rest, hasPassword: password !== '' };
}

/**
 * The mailbox `IMAP_URL` names, e.g. `imaps://user:password@imap.adiutor.dev`.
 * `imaps://` is TLS, `imap://` with `requireTLS=true` STARTTLS, and any other
 * `imap://` neither; the port is the usual one for that security when the URL
 * has none.
 *
 * @param url - `IMAP_URL`.
 * @returns The mailbox without its reply address, its password decoded, or
 *   `null` when the URL can't be read or names no user or password (a
 *   mailbox always signs in).
 */
export function imapUrlConfig(url: string): Omit<ImapConfig, 'replyAddress'> | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    (parsed.protocol !== 'imap:' && parsed.protocol !== 'imaps:') ||
    !parsed.username ||
    !parsed.password
  ) {
    return null;
  }
  let security: ImapSecurity = 'none';
  if (parsed.protocol === 'imaps:') {
    security = 'tls';
  } else if (parsed.searchParams.get('requireTLS') === 'true') {
    security = 'starttls';
  }
  try {
    return {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : DEFAULT_IMAP_PORTS[security],
      security,
      username: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
    };
  } catch {
    // A user or password that isn't valid percent-encoding.
    return null;
  }
}

/** Why a mailbox can't be used where Adiutor runs. */
export type ImapProblem = 'tlsRequired';

/**
 * What's wrong with a mailbox where Adiutor runs: in production, a connection
 * must be secured unless the server is on this computer (as `IMAP_URL` must,
 * `isProductionImapUrl` in `env-schema.ts`).
 *
 * @param config - The mailbox.
 * @param config.host - Its host.
 * @param config.security - How the connection is secured.
 * @param surroundings - Where Adiutor runs.
 * @param surroundings.production - Whether it's a production server.
 * @returns The problems, none when it can be used.
 */
export function imapProblems(
  { host, security }: Pick<ImapConfig, 'host' | 'security'>,
  { production }: { production: boolean },
): ImapProblem[] {
  return production && security === 'none' && !isLocalHostname(host) ? ['tlsRequired'] : [];
}

/**
 * The code a test login's error carries when the mailbox refused to create
 * the {@link PROCESSED_FOLDER} folder (`src/server/incoming-mail/`).
 */
export const FOLDER_REFUSED_CODE = 'EPROCESSEDFOLDER';

/**
 * The kinds of failure a mailbox's test login names (`imapFailureOf`), never
 * what the server replied: it couldn't be reached, didn't answer in time,
 * failed to secure the connection, refused the login, or refused to create
 * the folder mails move to.
 */
export const IMAP_FAILURES = ['unreachable', 'timedOut', 'tls', 'loginRefused', 'folder'] as const;

/** A kind of failure of a mailbox's test login ({@link IMAP_FAILURES}). */
export type ImapFailure = (typeof IMAP_FAILURES)[number];

/** Codes of a connection that took too long, from imapflow and from Node's network. */
const TIMEOUT_CODES = new Set([
  'CONNECT_TIMEOUT',
  'GREETING_TIMEOUT',
  'UPGRADE_TIMEOUT',
  'ETIMEOUT',
  'ETIMEDOUT',
]);

/** Codes of a certificate the connection couldn't trust, from Node's TLS. */
const CERTIFICATE_CODES = new Set([
  'ClosedAfterConnectTLS',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'CERT_HAS_EXPIRED',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/** Codes of a server that couldn't be reached, from imapflow and from Node's network. */
const UNREACHABLE_CODES = new Set([
  'NoConnection',
  'EConnectionClosed',
  'ClosedAfterConnectText',
  'EPROXY',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/**
 * The kind of a failed test login, from its error's flags and code alone
 * (imapflow's, or Node's for the network and TLS), so the reply a server gave
 * is never shown or logged.
 *
 * @param error - What the login threw.
 * @returns The kind, or `null` for an error that isn't a mailbox's (a bug).
 */
export function imapFailureOf(error: unknown): ImapFailure | null {
  const { code, authenticationFailed, tlsFailed } = (error ?? {}) as {
    code?: unknown;
    authenticationFailed?: unknown;
    tlsFailed?: unknown;
  };
  if (authenticationFailed === true) {
    return 'loginRefused';
  }
  if (tlsFailed === true) {
    return 'tls';
  }
  if (typeof code !== 'string') {
    return null;
  }
  if (code === FOLDER_REFUSED_CODE) {
    return 'folder';
  }
  if (TIMEOUT_CODES.has(code)) {
    return 'timedOut';
  }
  if (CERTIFICATE_CODES.has(code)) {
    return 'tls';
  }
  return UNREACHABLE_CODES.has(code) ? 'unreachable' : null;
}
