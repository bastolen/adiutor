/**
 * @file The key that stands for a person on a project's tasks, wherever the
 * browser has to name someone whose user ID it may not get: in the dialogs
 * that assign a task and change who is subscribed to it, in a text that's
 * being written (a mention), and on a mention shown to someone who may
 * write in the task (so a copy of it stays one). Someone at a
 * company never gets a user ID; a key says nothing about who the person is,
 * and is only valid in the project it was made for, so a key from a request,
 * from another project or from a company means nothing here. It's made as a
 * request's mention key is, with a purpose of its own (`../person-keys`).
 */
import { scopedPersonKey } from '../person-keys';

/** The order lists of people named by their key are shown in, as a request's lists have it. */
export { byNameThenKey } from '../person-keys';

/**
 * The purpose the keys' secret is worked out for (`derivedSecret`): their
 * own, apart from the requests' mention keys, so a key is never a signature
 * of anything else and never stands for someone outside the project.
 */
const KEY_PURPOSE = 'adiutor task person keys';

/**
 * The key that stands for a person in a project. It's the same every time,
 * so a dialog kept in the browser still names them, and it can't be turned
 * back into who they are or used in another project. Nothing is stored for
 * it: the server makes the keys of the people who may be named again and
 * compares. It's as long as a request's mention key, so the editor reads
 * both alike.
 *
 * @param projectId - The project the task is in.
 * @param userId - The person.
 * @returns Their key there.
 */
export default function personKey(projectId: string, userId: string): string {
  return scopedPersonKey(KEY_PURPOSE, projectId, userId);
}
