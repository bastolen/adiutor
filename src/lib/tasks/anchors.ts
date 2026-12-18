/**
 * @file The anchors of a task's page that a link can point at (decision
 * 0088): its description and each comment of its history
 * (`#comment-<entry ID>`). The Files card links to the text a file was sent
 * with by them, asking for the earlier chunks of the history that a comment
 * further back needs (`?earlier=`). Both are section IDs (`isSectionId` in
 * `src/lib/redirect.ts`), so signing in on the way keeps them.
 */
import { taskPath } from './number';

/** The anchor of a task's description, the card at the top of its page. */
export const TASK_DESCRIPTION_ANCHOR = 'task-description';

/**
 * The anchor of a comment in a task's history.
 *
 * @param entryId - The comment's entry ID.
 * @returns The anchor, e.g. `comment-019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b`.
 */
export function taskCommentAnchor(entryId: string): string {
  return `comment-${entryId}`;
}

/**
 * The address of a task's page with the earlier chunks of its history that
 * a text further back needs, without an anchor: for a link whose anchor the
 * browser keeps from the address it started at (an email's sign-in link).
 *
 * @param reference - The task's number with its key, e.g. "ABC-12".
 * @param earlier - How many earlier chunks of the history to show besides the latest.
 * @returns The path, e.g. `/tasks/ABC-12?earlier=1`.
 */
export function taskPathWithEarlier(reference: string, earlier = 0): string {
  return earlier > 0
    ? `${taskPath(reference)}?${new URLSearchParams({ earlier: String(earlier) })}`
    : taskPath(reference);
}

/**
 * The address of a task's page at one of its anchors, with the earlier
 * chunks of its history that the text there needs.
 *
 * @param reference - The task's number with its key, e.g. "ABC-12".
 * @param anchor - The anchor ({@link TASK_DESCRIPTION_ANCHOR}, {@link taskCommentAnchor}).
 * @param earlier - How many earlier chunks of the history to show besides the latest.
 * @returns The path, e.g. `/tasks/ABC-12?earlier=1#comment-…`.
 */
export function taskPathAt(reference: string, anchor: string, earlier = 0): string {
  return `${taskPathWithEarlier(reference, earlier)}#${anchor}`;
}
