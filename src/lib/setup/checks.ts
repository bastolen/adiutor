/**
 * @file The guided setup's server check (decision 0097): what it looks at
 * and how each part stands. The server reads all of it
 * (`src/server/setup/checks.ts`) but the address the page was opened at,
 * which only the browser knows for sure behind a proxy.
 */
import type { StorageView } from '../storage';

/** How a checked part stands. Only `attention` counts as something to fix. */
export type CheckStatus = 'fine' | 'attention' | 'notSetUp';

/** Each way the server's address can be: over https, on this computer only, or neither. */
export type AddressState = 'secure' | 'local' | 'insecure';

/**
 * Each way the background jobs can be: the last tick on time or late, or none
 * yet, soon after the account was made (`waiting`) or longer ago (`never`).
 */
export type JobsState = 'fine' | 'late' | 'waiting' | 'never';

/**
 * Each way the visitor's IP address can be: one to compare with their own
 * (`network` for IPv6, of which only the first half is kept), not needed on
 * this computer, a private one, or none that could be read.
 */
export type IpState = 'address' | 'network' | 'local' | 'private' | 'unknown';

/** Each way the mail server can be: set up, named by a `SMTP_URL` that can't be read, or missing. */
export type MailState = 'fine' | 'unreadable' | 'missing';

/**
 * Each way the storage can be: set up (with attaching files on, or off), not
 * reached, reached but not set up as Adiutor's, not chosen, or turned off by
 * the server's environment.
 */
export type StorageState = 'fine' | 'fineButOff' | 'unreachable' | 'notSetUp' | 'missing' | 'off';

/** What the server check shows. */
export interface ServerChecks {
  /** The address the server is set to, e.g. `https://support.adiutor.dev`. */
  address: { state: AddressState; origin: string };
  /** The background jobs, and when the last tick started. */
  jobs: { state: JobsState; lastTickAt: Date | null };
  /** The visitor's own IP address, as the server reads it, when there's one to show. */
  ip: { state: IpState; address: string };
  /** The mail server's name and the sender; empty without one. */
  mail: { state: MailState; host: string; from: string };
  /** Where files are kept, without any secret. */
  storage: { state: StorageState; view: StorageView | null };
  /** When this was read. */
  checkedAt: Date;
}

/** A checked part's name. */
export type CheckName = 'address' | 'jobs' | 'ip' | 'mail' | 'storage';

/** How each state of each part stands. */
const STATUS_OF: {
  [Name in CheckName]: Record<ServerChecks[Name]['state'], CheckStatus>;
} = {
  address: { secure: 'fine', local: 'fine', insecure: 'attention' },
  jobs: { fine: 'fine', late: 'attention', waiting: 'notSetUp', never: 'attention' },
  ip: {
    address: 'fine',
    network: 'fine',
    local: 'fine',
    private: 'attention',
    unknown: 'attention',
  },
  mail: { fine: 'fine', unreadable: 'attention', missing: 'notSetUp' },
  storage: {
    fine: 'fine',
    fineButOff: 'fine',
    unreachable: 'attention',
    notSetUp: 'attention',
    missing: 'notSetUp',
    off: 'notSetUp',
  },
};

/**
 * How every part stands.
 *
 * @param checks - What the server read.
 * @returns The status of each part.
 */
export function checkStatuses(checks: ServerChecks): Record<CheckName, CheckStatus> {
  return {
    address: STATUS_OF.address[checks.address.state],
    jobs: STATUS_OF.jobs[checks.jobs.state],
    ip: STATUS_OF.ip[checks.ip.state],
    mail: STATUS_OF.mail[checks.mail.state],
    storage: STATUS_OF.storage[checks.storage.state],
  };
}
