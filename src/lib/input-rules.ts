/**
 * @file The parts of the input rules that client components need too: input
 * limits and the slug suggestion. Client components import them from here,
 * not from `validation.ts`, so zod and the schemas stay on the server; keep
 * this file free of zod (`src/client-imports.test.ts` checks it).
 */

/** The minimum length of a new password (`passwordSchema`, and Better Auth's `minPasswordLength`). */
export const MIN_PASSWORD_LENGTH = 12;

/** The maximum length of a new password (`passwordSchema`, Better Auth's `maxPasswordLength` and the password fields' `maxLength`). */
export const MAX_PASSWORD_LENGTH = 128;

/** The longest passkey name (`passkeyNameSchema`, and the name field on the Security page). */
export const PASSKEY_NAME_MAX_LENGTH = 64;

/**
 * The longest reason a staff member may give for signing in as a user
 * (`impersonationReasonSchema`, and the reason field's `maxLength`).
 */
export const IMPERSONATION_REASON_MAX_LENGTH = 200;

/** The most addresses one bulk invitation may contain (`inviteManyByEmail` and the invite form). */
export const MAX_BULK_INVITES = 20;

/**
 * The longest name: a person's, a company's or the staff's (`nameSchema`,
 * `companyNameSchema`, `staffNameSchema`, and those fields' `maxLength`).
 */
export const NAME_MAX_LENGTH = 100;

/** The longest title of a request (`requestTitleSchema`, and the title fields' `maxLength`). */
export const REQUEST_TITLE_MAX_LENGTH = 150;

/** The longest title of a project's task (`taskTitleSchema`, and the title fields' `maxLength`). */
export const TASK_TITLE_MAX_LENGTH = 150;

/** The most subtasks one task holds (`subtaskRefusal`, decision 0088). */
export const MAX_SUBTASKS = 50;

/**
 * The longest task number someone may type to add a task as a subtask
 * (the field's `maxLength`): a key, a dash and a number, with room to spare.
 */
export const TASK_REFERENCE_MAX_LENGTH = 30;

/** The most items a task's checklist holds (`addChecklistItem`, decision 0088). */
export const MAX_CHECKLIST_ITEMS = 50;

/**
 * The most entries of time a task holds that aren't removed (`logTaskTime`,
 * decision 0093), all of which its page lists.
 */
export const MAX_TASK_TIME_ENTRIES = 500;

/** The longest item of a task's checklist (`taskChecklistItemSchema`, and its fields' `maxLength`). */
export const TASK_CHECKLIST_ITEM_MAX_LENGTH = 200;

/**
 * The longest description of a request and the longest reply to one
 * (`requestDescriptionSchema`, `requestReplySchema`, and those fields' `maxLength`).
 */
export const REQUEST_TEXT_MAX_LENGTH = 10_000;

/**
 * The longest prefix request numbers are shown with, "AD" in "AD-142"
 * (`requestPrefixSchema`, and the prefix field's `maxLength`).
 */
export const REQUEST_PREFIX_MAX_LENGTH = 5;

/** The longest name of a request type (`requestTypeNameSchema`, and its field's `maxLength`). */
export const REQUEST_TYPE_NAME_MAX_LENGTH = 40;

/** The longest name of a tag (`tagNameSchema`, and its field's `maxLength`). */
export const TAG_NAME_MAX_LENGTH = 40;

/**
 * The most milestones a project has open at once (`addProjectMilestone`,
 * `reopenProjectMilestone`, decision 0088). Closed ones don't count: a
 * milestone is never deleted, so a project that runs for years closes them
 * instead, up to {@link MAX_PROJECT_MILESTONES_IN_ALL}.
 */
export const MAX_PROJECT_MILESTONES = 50;

/**
 * The most milestones a project ever has, closed ones included
 * (`addProjectMilestone`, decision 0088): a milestone is never deleted, so
 * this bounds the rows a project's lists and choices read, however long it
 * runs.
 */
export const MAX_PROJECT_MILESTONES_IN_ALL = 200;

/** The longest name of a project's milestone (`milestoneNameSchema`, and its field's `maxLength`). */
export const MILESTONE_NAME_MAX_LENGTH = 60;

/**
 * The longest text that says what a project's milestone is about
 * (`milestoneDescriptionSchema`, and its field's `maxLength`): one line, like
 * a request type's.
 */
export const MILESTONE_DESCRIPTION_MAX_LENGTH = 200;

/**
 * The most labels a project has in use at once (`addProjectLabel`,
 * `restoreProjectLabel`, decision 0088). Archived ones don't count: a label
 * is never deleted, so it's archived instead, up to
 * {@link MAX_PROJECT_LABELS_IN_ALL}.
 */
export const MAX_PROJECT_LABELS = 50;

/**
 * The most labels a project ever has, archived ones included
 * (`addProjectLabel`, decision 0088): a label is never deleted, so this
 * bounds the rows a project's lists, choices and new keys read, however long
 * it runs.
 */
export const MAX_PROJECT_LABELS_IN_ALL = 100;

/** The longest name of a project's label (`labelNameSchema`, and its field's `maxLength`): a tag's. */
export const LABEL_NAME_MAX_LENGTH = TAG_NAME_MAX_LENGTH;

/** The most labels one task holds (decision 0088), as many as a request holds tags. */
export const MAX_LABELS_PER_TASK = 10;

/** The most tasks of its project one task is linked to (`taskLinkRefusal`, decision 0088). */
export const MAX_TASK_LINKS = 20;

/** The most requests one task is linked to (`linkRequestToTask`). */
export const MAX_REQUESTS_PER_TASK = 20;

/** The most tasks one request is linked to (`linkRequestToTask`). */
export const MAX_TASKS_PER_REQUEST = 20;

/** The most tags one request holds (`changeRequestTags`, decision 0073). */
export const MAX_TAGS_PER_REQUEST = 10;

/** The most requests one request is linked to (`linkRequests`, decision 0077). */
export const MAX_LINKS_PER_REQUEST = 20;

/** The longest comment a rating holds (`rateRequest`, decision 0079, and its field's `maxLength`). */
export const RATING_COMMENT_MAX_LENGTH = 1000;

/**
 * The longest request number the staff may type to link or merge a request
 * (`requestReferenceSchema`, and its field's `maxLength`): a prefix, a dash
 * and a number, with room to spare.
 */
export const REQUEST_REFERENCE_MAX_LENGTH = 30;

/** The most tags a list of requests is filtered by at once (`parseTagFilter`, decision 0073). */
export const MAX_TAG_FILTER = 5;

/**
 * The most labels a project's Tasks table and board are filtered by at once
 * (`listTasks`, `listTaskBoard`, decision 0088), as many tags as a list of
 * requests is.
 */
export const MAX_LABEL_FILTER = MAX_TAG_FILTER;

/** The longest name of a custom field (`fieldNameSchema`, and its field's `maxLength`). */
export const FIELD_NAME_MAX_LENGTH = 40;

/**
 * The longest text that says what a custom field is for, shown as its hint
 * (`fieldDescriptionSchema`, and its field's `maxLength`): one line.
 */
export const FIELD_DESCRIPTION_MAX_LENGTH = 200;

/** The longest name of an option of a choice field (`fieldOptionNameSchema`, and its `maxLength`). */
export const FIELD_OPTION_NAME_MAX_LENGTH = 60;

/** The most custom fields that are active (not archived) at once (decision 0078). */
export const MAX_ACTIVE_FIELDS = 50;

/** The most active options a choice field has (decision 0078). */
export const MAX_FIELD_OPTIONS = 50;

/**
 * The most options a choice field keeps, archived ones too: options are
 * never deleted, and a save of the field sends them all, so this bounds the
 * work one save makes.
 */
export const MAX_FIELD_OPTIONS_KEPT = 4 * MAX_FIELD_OPTIONS;

/** The longest value of a short text field: one line. */
export const FIELD_SHORT_TEXT_MAX_LENGTH = 200;

/** The longest value of a long text field: plain text of several lines. */
export const FIELD_LONG_TEXT_MAX_LENGTH = 2000;

/**
 * The longest text that says what a request type is for
 * (`requestTypeDescriptionSchema`, and its field's `maxLength`).
 */
export const REQUEST_TYPE_DESCRIPTION_MAX_LENGTH = 200;

/**
 * The longest title of a saved reply (`savedReplyTitleSchema`, and its field's `maxLength`). Its
 * text may be as long as a reply (`REQUEST_TEXT_MAX_LENGTH`).
 */
export const SAVED_REPLY_TITLE_MAX_LENGTH = 80;

/**
 * The longest text that says what was done in logged time
 * (`timeDescriptionSchema`, and its field's `maxLength`): one line.
 */
export const TIME_DESCRIPTION_MAX_LENGTH = 300;

/**
 * The longest reference of a bundle of reserved hours, such as an order
 * number (`bundleReferenceSchema`, and its field's `maxLength`): one line.
 */
export const BUNDLE_REFERENCE_MAX_LENGTH = 100;

/**
 * The longest note the staff keep on a bundle (`bundleNoteSchema`, and its
 * field's `maxLength`): one line.
 */
export const BUNDLE_NOTE_MAX_LENGTH = 300;

/** The longest name of an SLA (`slaNameSchema`, and its field's `maxLength`). */
export const SLA_NAME_MAX_LENGTH = 60;

/**
 * The most request types one save of an SLA's times may send (`setSlaTimes`):
 * far more than any list of types, and a bound on the work a crafted form makes.
 */
export const SLA_TIMES_MAX_TYPES = 500;

/** The longest name of a closed day (`slaClosedDayNameSchema`, and its field's `maxLength`). */
export const SLA_CLOSED_DAY_NAME_MAX_LENGTH = 60;

/** The longest URL name (`slugSchema`, `slugify`, and the URL name field's `maxLength`). */
export const SLUG_MAX_LENGTH = 60;

/** The longest error class name that is reported or stored (also the digest, route path and code of an error). */
export const ERROR_NAME_MAX_LENGTH = 100;

/** The longest error message that is reported or stored (`reportErrorAction` and `recordAppError`). */
export const ERROR_MESSAGE_MAX_LENGTH = 500;

/** The longest SQL of a failed query that is stored (`recordAppError`); queries run long. */
export const ERROR_QUERY_MAX_LENGTH = 4000;

/** The longest stack trace of an error that is stored (`recordAppError`), whole frames only. */
export const ERROR_STACK_MAX_LENGTH = 4000;

/** The longest page path that is reported or stored (`reportErrorAction` and `recordAppError`). */
export const ERROR_PATH_MAX_LENGTH = 300;

/** The longest name of a webhook (`webhookNameSchema`, and the name field's `maxLength`). */
export const WEBHOOK_NAME_MAX_LENGTH = 80;

/** The longest address of a webhook (`webhookUrlProblem`, and the URL field's `maxLength`). */
export const WEBHOOK_URL_MAX_LENGTH = 2048;

/**
 * The largest logo or browser tab icon a staff Admin may upload, in MB
 * (`setBrandImage`, and the logo and icon cards' file fields).
 */
export const BRAND_IMAGE_MAX_MB = 1;

/**
 * The widest and highest a logo or browser tab icon may be, in pixels, read
 * from the image's header before anything decodes it (`imageFacts`).
 */
export const BRAND_IMAGE_MAX_SIDE = 4096;

/** The lowest a logo may be, in pixels: it shows up to 32 pixels high, on screens of every density. */
export const BRAND_LOGO_MIN_HEIGHT = 32;

/** The narrowest and lowest an own browser tab icon may be, in pixels. */
export const BRAND_ICON_MIN_SIDE = 32;

/** The images a logo or browser tab icon may be, for the file fields' `accept`. */
export const BRAND_IMAGE_ACCEPT = 'image/png,image/jpeg,.png,.jpg,.jpeg';

/**
 * A name's Latin letters and digits, for a key or a slug made from it:
 * without accents (`NFKD`), in lower case, with one separator for every
 * other run of characters and none at either end. A script without a Latin
 * form leaves nothing.
 *
 * @param name - The name.
 * @param separator - What goes between the words.
 * @returns The words, e.g. `adiutor-b-v` for "Adiutor B.V." with `-`.
 */
export function latinWords(name: string, separator: '-' | '_'): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, separator)
    .replace(new RegExp(`^${separator}+|${separator}+$`, 'g'), '');
}

/**
 * Turns a company name into a slug suggestion, e.g. "Adiutor B.V." → "adiutor-b-v".
 *
 * @param name - The company name.
 * @returns A slug made of lower-case letters, digits and dashes.
 */
export function slugify(name: string): string {
  return latinWords(name, '-').slice(0, SLUG_MAX_LENGTH);
}

/** Longest client ID or client secret of a sign-in provider (GitHub, Google) Settings takes. */
export const PROVIDER_FIELD_MAX_LENGTH = 255;
