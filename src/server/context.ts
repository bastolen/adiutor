/**
 * @file What services need to run: a database, a way to send email, the
 * app's public URL, where attached files are kept, what tidies up after a
 * change to who's in a project and, during a request, who's making it and
 * in which language.
 *
 * Services receive this explicitly instead of importing globals, so tests can
 * run them against a test database and capture emails.
 */
import type { Database, DatabaseTransaction } from '@/db';
import type { Email } from '@/lib/email';
import type { Locale } from '@/lib/i18n/locales';
import type { RequestInfo } from '@/lib/request/request-info';
import type { FileStorage } from '@/server/storage';

/**
 * Who may have lost their place in a project through a change to who's in
 * it: one person (a staff member taken off it), or everyone at a company
 * (its access taken away, or its level changed).
 */
export type ProjectPeopleChange = { projectId: string } & (
  { userId: string } | { companyId: string }
);

/**
 * Dependencies passed to every service function.
 */
export interface ServiceContext {
  /** Database client. */
  db: Database;
  /** Sends an email. */
  sendEmail: (email: Email) => Promise<void>;
  /** Public base URL of the app, used in links (no trailing slash). */
  baseUrl: string;
  /** Reads where the current request came from; absent outside requests (tests, scripts). */
  requestInfo?: () => Promise<RequestInfo>;
  /**
   * Reads the current request's language, for an email to the person making
   * the request (`requesterLocale`, e.g. an invite link's confirmation);
   * absent outside requests (tests, scripts, background jobs), where Adiutor's
   * default language stands in.
   */
  requestLocale?: () => Promise<Locale>;
  /**
   * The storage attached files go to now (`activeStorage`), or `null` when
   * none is chosen; absent where files are never handled. Tests give a
   * folder of their own.
   */
  storage?: () => Promise<FileStorage | null>;
  /**
   * Tidies up after a change to who's in a project, in its transaction: takes
   * the people who lost their place off the project's tasks (`tidyTaskPeople`
   * in `src/server/tasks/`). The projects module can't import the tasks,
   * which import it, so the running app (`app-context.ts`) and the tests hand
   * it over here. Absent where no project changes (scripts, jobs), and then
   * skipped: who's on a task is only read as far as they still count, so
   * this is tidiness, never the check.
   */
  afterProjectPeopleChange?: (
    tx: DatabaseTransaction,
    change: ProjectPeopleChange,
  ) => Promise<unknown>;
}
