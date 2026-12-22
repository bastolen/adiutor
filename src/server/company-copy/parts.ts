/**
 * @file Divides a copy over the parts its ZIP is downloaded in, so one
 * download never takes too long: everything Adiutor writes itself goes in
 * the first part, and the attached files fill the parts in order.
 */

/** Something to put in a copy: a piece of text, or an attached file. */
export type NewEntry =
  | {
      /** Its path in the ZIP. */
      path: string;
      /** The text. */
      content: string;
    }
  | {
      /** Its path in the ZIP. */
      path: string;
      /** The attached file. */
      attachmentId: string;
      /** Its size in bytes. */
      size: number;
    };

/** How far the parts are filled. */
export interface PartsSoFar {
  /** How many parts there are. */
  parts: number;
  /** How many bytes the last one holds. */
  partSize: number;
  /** How many bytes all of them hold. */
  size: number;
}

/** The most bytes in a part: 1 GB. */
export const PART_BYTES = 1024 * 1024 * 1024;

/** The most bytes in a part on Vercel, which stops a download after a few minutes: 200 MB. */
export const VERCEL_PART_BYTES = 200 * 1024 * 1024;

/**
 * Puts entries in parts, going on where the last step stopped. A file that
 * doesn't fit in the last part starts a new one, so a file larger than a
 * part gets one to itself.
 *
 * @param entries - The entries, in order.
 * @param so - How far the parts are filled.
 * @param limit - The most bytes in a part.
 * @returns The entries with their part, and how far the parts are filled now.
 */
export default function placeInParts(
  entries: readonly NewEntry[],
  so: PartsSoFar,
  limit: number,
): { placed: { entry: NewEntry; part: number }[]; so: PartsSoFar } {
  let { parts, partSize, size } = so;
  const placed = entries.map((entry) => {
    if ('content' in entry) {
      const bytes = Buffer.byteLength(entry.content);
      size += bytes;
      partSize += parts === 1 ? bytes : 0;
      return { entry, part: 1 };
    }
    if (partSize > 0 && partSize + entry.size > limit) {
      parts += 1;
      partSize = 0;
    }
    partSize += entry.size;
    size += entry.size;
    return { entry, part: parts };
  });
  return { placed, so: { parts, partSize, size } };
}
