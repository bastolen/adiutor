/**
 * @file The marker line of an email that can be answered by replying
 * (`##- Reply above this line to answer -##`): the email's first line, so a
 * reply's own text is what stands above it once the email is quoted. Its
 * ends are the same in every language, so the reply is cut without knowing
 * the language it was written in. Pure, so templates may import it.
 */

/** How the marker line starts. */
export const REPLY_MARKER_OPEN = '##-';

/** How the marker line ends. */
export const REPLY_MARKER_CLOSE = '-##';

/**
 * The marker line around its sentence, which is in the reader's language.
 *
 * @param sentence - E.g. "Reply above this line to answer".
 * @returns E.g. `##- Reply above this line to answer -##`.
 */
export function replyMarkerLine(sentence: string): string {
  return `${REPLY_MARKER_OPEN} ${sentence} ${REPLY_MARKER_CLOSE}`;
}
