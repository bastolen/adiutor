/**
 * @file The frames of an error's stack, as the error log stores them
 * (`server/app-errors.ts`): where in the code it happened, without the
 * error's message, which can hold values and is stored apart. Each frame is
 * rebuilt from the parts V8 writes, so nothing else in a line is kept: a
 * method's alias (`[as …]`) and a name that isn't made of identifiers can
 * come from a value (a computed key), so they never are; a value that is one
 * plain word could still pass for a name, but only where code names a
 * function after a value. Free of dependencies on
 * the server, so it can be tested on its own; the server maps the places
 * through the build's source maps (`server/source-positions.ts`).
 */
import { withoutControlCharacters } from './character-rules';
import { CUT_MARK } from './cut-text';

/** A place in a file, as a stack frame names it: 1-based line and column. */
export interface CodePosition {
  /** The file's path or `file://` address. */
  file: string;
  /** Its line, from 1. */
  line: number;
  /** Its column, from 1. */
  column: number;
}

/**
 * Finds where a place in the built code came from, e.g. through the build's
 * source maps (`loadBuildSourceMaps` in `src/server/source-positions.ts`).
 */
export type PositionMapper = (position: CodePosition) => CodePosition | undefined;

/** How {@link formatStackFrames} writes the frames. */
export interface StackFrameOptions {
  /** The app's folder, e.g. `process.cwd()`: paths in it are stored relative to it. */
  root: string;
  /** The longest the frames may be in all. */
  length: number;
  /** Finds where a place in the built code came from, if anything does. */
  mapPosition?: PositionMapper;
}

/** A frame, in parts: `at [async ][new ]name (location)` or `at [async ]location`. */
interface ParsedFrame {
  /** `async ` and `new `, as V8 writes them. */
  prefix: string;
  /** The function's name, or `undefined` for a frame with a place alone. */
  name: string | undefined;
  /** The place, when it's one in a file. */
  position: CodePosition | undefined;
  /** The location as it is otherwise: `native`, `index 1` or `<anonymous>`. */
  other: string | undefined;
}

/**
 * A place in a file, `path:line:column`, whose path holds no ` (` and no
 * comma: so the end of a name can't pass for a path (`x (/srv/y:1:2) z
 * (/app/a.js:3:4)` names `/app/a.js`), and neither can an eval's location,
 * which names two.
 */
const POSITION_PATTERN = String.raw`(?:(?! \()[^,])+:\d+:\d+`;

/** A location: a place in a file, or what V8 writes without one. */
const LOCATION_PATTERN = String.raw`${POSITION_PATTERN}|native|<anonymous>|index \d+`;

/**
 * A frame as V8 writes it. The name is everything before the last ` (`, so
 * whatever a name holds stays in the name, which {@link PLAIN_NAME} judges.
 */
const FRAME = new RegExp(
  String.raw`^at (async )?(new )?(?:(.+) \((${LOCATION_PATTERN})\)|(${LOCATION_PATTERN}))$`,
);

/** A place in a file, in parts. */
const POSITION = /^(.+):(\d+):(\d+)$/;

/** A method's alias, which names the key it was called by and so can be a value. */
const ALIAS = / \[as [^\]]*\]$/;

/**
 * A name made of identifiers (letters, digits, `_`, `$`, `#`, `<anonymous>`)
 * joined by dots, with `get ` or `set ` before the last: `Object.<anonymous>`,
 * `NodePgPreparedQuery.queryWithCache`, `Foo.get value`, `Foo.#run`.
 */
const PLAIN_NAME = /^(?:[\w$<>#]+\.)*(?:get |set )?[\w$<>#]+$/;

/**
 * The parts of a frame, if it has the shape V8 writes.
 *
 * @param frame - One frame, e.g. `at async u (/app/.next/server/chunks/ssr/a.js:1:16850)`.
 * @returns Its parts, or `undefined` for any other line.
 */
function parseFrame(frame: string): ParsedFrame | undefined {
  const match = FRAME.exec(frame);
  if (!match) {
    return undefined;
  }
  const [, isAsync = '', isNew = '', name, inParentheses, alone] = match;
  const location = inParentheses ?? alone ?? '';
  const place = POSITION.exec(location);
  const position = place
    ? { file: place[1] ?? '', line: Number(place[2]), column: Number(place[3]) }
    : undefined;
  return {
    prefix: `${isAsync}${isNew}`,
    name,
    position,
    other: position ? undefined : location,
  };
}

/**
 * The place a frame names in a file, if it names one.
 *
 * @param frame - One frame, as {@link stackFrameLines} gives it.
 * @returns Its place, or `undefined`.
 */
export function framePosition(frame: string): CodePosition | undefined {
  return parseFrame(frame)?.position;
}

/**
 * The frames' lines of a stack, without the message before them: everything
 * up to the end of the message and its line break goes (found in the stack
 * as it is), so a line in the message that looks like a frame never passes
 * for one, not even of a message shortened after the stack was written,
 * whose end then isn't followed by one. Only `at …` lines stay, each on one
 * line.
 *
 * @param stack - The error's `stack`, whatever it is.
 * @param message - The error's message, whatever it is.
 * @returns The lines, or `null` when either isn't text, the message isn't in the stack or no frame is.
 */
export function stackFrameLines(stack: unknown, message: unknown): string[] | null {
  if (typeof stack !== 'string' || typeof message !== 'string' || !stack) {
    return null;
  }
  const end = message ? stack.indexOf(`${message}\n`) : 0;
  if (end === -1) {
    return null;
  }
  const afterMessage = message ? stack.slice(end + message.length) : stack.replace(/^[^\n]*/, '');
  const lines = afterMessage
    .split('\n')
    .map((line) => withoutControlCharacters(line, ' ').trim())
    .filter((line) => line.startsWith('at '));
  return lines.length > 0 ? lines : null;
}

/**
 * A path relative to the app's folder, so no server or home folder is
 * stored: `file:///app/src/x.ts`, `/app/src/x.ts`, Turbopack's
 * `turbopack:///[project]/src/x.ts` and Windows' `C:\app\src\x.ts` all become
 * `src/x.ts` (an address is decoded: `%20` is a space). A path outside the
 * folder stays as it is.
 *
 * @param file - The path or address.
 * @param root - The app's folder.
 * @returns The path, relative when it's in the folder.
 */
function relativePath(file: string, root: string): string {
  let decoded = file;
  if (file.startsWith('file://')) {
    try {
      decoded = decodeURIComponent(file);
    } catch {
      // A `%` that isn't an escape is part of the name.
    }
  }
  const path = decoded
    .replaceAll('\\', '/')
    .replace(/^turbopack:\/\/\/?\[project\]\//, '')
    .replace(/^file:\/\//, '')
    .replace(/^\/([A-Za-z]:\/)/, '$1');
  const folder = root.replaceAll('\\', '/').replace(/\/+$/, '');
  return folder && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;
}

/**
 * Writes a frame again from its parts: at the place it came from when the
 * mapper knows it, the path relative to the app's folder, without a
 * method's alias, and its name only when it's made of identifiers.
 *
 * @param frame - The frame's parts.
 * @param options - The app's folder and the mapper.
 * @returns The frame, e.g. `at async u (src/server/audit.ts:132:16)`.
 */
function writeFrame(frame: ParsedFrame, options: StackFrameOptions): string {
  let location = frame.other ?? '';
  if (frame.position) {
    const place = options.mapPosition?.(frame.position) ?? frame.position;
    location = `${relativePath(place.file, options.root)}:${place.line}:${place.column}`;
  }
  if (frame.name === undefined) {
    return `at ${frame.prefix}${location}`;
  }
  const withoutAlias = frame.name.replace(ALIAS, '');
  const name = PLAIN_NAME.test(withoutAlias) ? withoutAlias : '<anonymous>';
  return `at ${frame.prefix}${name} (${location})`;
}

/**
 * The frames as the error log stores them, one per line: each rebuilt from
 * the parts V8 writes (any other line is left out), at the place it came
 * from when `mapPosition` knows it, with paths relative to the app's folder;
 * whole frames are kept up to the length, and a cut stack ends with a line
 * of its own that says so (`…`).
 *
 * @param lines - The frames' lines, from {@link stackFrameLines}.
 * @param options - The app's folder, the longest the frames may be and the mapper.
 * @returns The frames, or `null` when none is left or not even the first fits.
 */
export function formatStackFrames(lines: string[], options: StackFrameOptions): string | null {
  const frames = lines.flatMap((line) => {
    const frame = parseFrame(line);
    return frame ? [writeFrame(frame, options)] : [];
  });
  if (frames.length === 0) {
    return null;
  }
  const whole = frames.join('\n');
  if (whole.length <= options.length) {
    return whole;
  }
  // Each kept frame takes its length and a line break; the mark takes the last line.
  let total = CUT_MARK.length;
  const kept = [];
  for (const frame of frames) {
    total += frame.length + 1;
    if (total > options.length) {
      break;
    }
    kept.push(frame);
  }
  return kept.length > 0 ? [...kept, CUT_MARK].join('\n') : null;
}
