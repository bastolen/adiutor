/**
 * @file Names for the files in a copy's ZIP. An attached file's name was
 * cleaned when it was uploaded (`cleanAttachmentName`); this makes it safe
 * to unpack anywhere too: it can't point outside its folder, Windows takes
 * it, it's short enough for every system, and no two files in a folder overwrite
 * each other, also where upper and lower case are the same.
 */

/** What no name may hold: separators, what Windows refuses, and characters nobody sees. */
// eslint-disable-next-line no-control-regex -- Control characters are exactly what's removed.
const REFUSED = /[/\\:*?"<>|\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069]/g;

/** The names Windows keeps for devices, whatever their extension. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;

/**
 * How long a name may be, in characters and in bytes: systems stop at 255
 * characters (Windows, macOS) or bytes (Linux), and Windows at 260 for the
 * whole path. This leaves room for a number and the folders above it.
 */
const LONGEST = { characters: 120, bytes: 200 } as const;

/** The longest ending that still counts as a file's extension, with its dot. */
const LONGEST_EXTENSION = 16;

/** What a name becomes when nothing of it is left. */
const NAMELESS = 'file';

/**
 * Splits a name into its base and its extension.
 *
 * @param name - The name.
 * @returns Both; the extension with its dot, or empty.
 */
function split(name: string): [base: string, extension: string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 && name.length - dot <= LONGEST_EXTENSION
    ? [name.slice(0, dot), name.slice(dot)]
    : [name, ''];
}

/**
 * Shortens a name that's too long to unpack, keeping its extension and whole
 * characters.
 *
 * @param name - The name.
 * @returns The name, at most {@link LONGEST}.
 */
function shorten(name: string): string {
  const [base, extension] = split(name);
  const kept = [...base];
  while (
    kept.length > 0 &&
    (kept.length + extension.length > LONGEST.characters ||
      Buffer.byteLength(kept.join('') + extension) > LONGEST.bytes)
  ) {
    kept.pop();
  }
  return kept.length === [...base].length ? name : `${kept.join('').trimEnd()}${extension}`;
}

/**
 * Makes one name safe as a file's name in a ZIP.
 *
 * @param name - The name, as stored.
 * @returns The name: never empty, too long, `.` or `..`, and without a separator.
 */
export function safeZipName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(REFUSED, '_')
    // A name of dots is a folder, and Windows drops dots and spaces at the end.
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return shorten(cleaned || NAMELESS).replace(DEVICE, '_$&');
}

/**
 * Gives a folder's files their names: each safe, and the later ones of the
 * same name numbered ("plan.pdf", "plan (2).pdf").
 *
 * @param names - The names, as stored, in order.
 * @returns The names in the ZIP, in the same order.
 */
export function zipNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const safe = safeZipName(name);
    const [base, extension] = split(safe);
    let candidate = safe;
    for (let number = 2; taken.has(candidate.toLowerCase()); number += 1) {
      candidate = `${base} (${number})${extension}`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}
