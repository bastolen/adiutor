/**
 * @file Where a place in the built server code came from, through the
 * build's source maps, for the stack the error log stores
 * (`storedStack` in `app-errors.ts`). Next.js keeps an error's `stack` at
 * the built chunks (it sets `Error.prepareStackTrace`), and Node's source
 * maps stay off in production: turned on for the whole server, Node would
 * keep every map it parsed for as long as the process runs. So only when an
 * error is stored are the maps of its frames' chunks read, and only those
 * under `.next/server`: never another file (a job run with tsx already names
 * its `.ts` files), at most {@link MAX_SOURCE_MAPS} of
 * {@link MAX_SOURCE_MAP_BYTES} in all, without the source text they carry,
 * for one error at a time (an error stored meanwhile keeps its frames at the
 * chunks, so a burst of errors never holds more than one error's maps), and
 * nothing is kept once the error is stored.
 */
import { readFile, stat } from 'node:fs/promises';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CodePosition, PositionMapper } from '@/lib/stack-frames';

/** The most source maps read for one error. */
export const MAX_SOURCE_MAPS = 4;

/**
 * The most bytes of source maps read for one error, in all: the build's
 * largest map is about 4 MB, a page's chunks are mostly well under 1 MB, and
 * a parsed map takes about six times its size while it's read.
 */
export const MAX_SOURCE_MAP_BYTES = 8 * 1024 * 1024;

/** How much {@link loadBuildSourceMaps} may read. */
export interface SourceMapLimits {
  /** The most maps. */
  maps: number;
  /** The most bytes, in all. */
  bytes: number;
}

/** Whether an error's maps are being read now: only one error's are, at a time. */
let reading = false;

/** A chunk's source map, with what its sources are resolved against. */
interface LoadedSourceMap {
  /** The map, without its source text. */
  map: SourceMap;
  /** The folder of the map's file. */
  folder: string;
  /** The map's `sourceRoot`, if any. */
  sourceRoot: string;
}

/**
 * A frame's file as a path in the build's server folder, which is the only
 * place whose maps are read.
 *
 * @param file - The file, as the frame names it (a path or `file://` address).
 * @param root - The app's folder.
 * @returns The resolved path, or `undefined` for any other file.
 */
function buildFile(file: string, root: string): string | undefined {
  try {
    const path = resolve(file.startsWith('file://') ? fileURLToPath(file) : file);
    const server = `${resolve(root, '.next', 'server')}${sep}`;
    return path.startsWith(server) && path.endsWith('.js') ? path : undefined;
  } catch {
    // An address `fileURLToPath` refuses names no file of the build.
    return undefined;
  }
}

/**
 * Whether a parsed file is a source map Node can read: version 3, with its
 * mappings or, for an index map, its sections.
 *
 * @param value - The parsed file.
 * @returns Whether it's a source map.
 */
function isSourceMapPayload(value: unknown): value is SourceMapPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const payload: { version?: unknown; mappings?: unknown; sections?: unknown } = value;
  return (
    payload.version === 3 &&
    (typeof payload.mappings === 'string' || Array.isArray(payload.sections))
  );
}

/**
 * Reads a chunk's source map, without the source text it carries (the
 * largest part, and not needed to find a place).
 *
 * @param file - The chunk, in the build's server folder.
 * @returns The map, or `undefined` when it's missing or not a source map.
 */
async function readSourceMap(file: string): Promise<LoadedSourceMap | undefined> {
  try {
    const payload: unknown = JSON.parse(await readFile(`${file}.map`, 'utf8'), (key, value) =>
      key === 'sourcesContent' ? undefined : value,
    );
    if (!isSourceMapPayload(payload)) {
      return undefined;
    }
    return {
      map: new SourceMap(payload),
      folder: dirname(file),
      sourceRoot: typeof payload.sourceRoot === 'string' ? payload.sourceRoot : '',
    };
  } catch {
    // A missing or broken map leaves its frames at the chunk.
    return undefined;
  }
}

/**
 * A source as a path: Turbopack writes it as an address relative to the
 * map's folder, with `(app)` as `%28app%29`; an address with a scheme stays
 * one (`turbopack:///[project]/src/x.ts`), except `file://`.
 *
 * @param source - The source, as the map names it.
 * @param loaded - The map it's from.
 * @returns The path.
 */
function sourcePath(source: string, loaded: LoadedSourceMap): string {
  if (source.startsWith('file://')) {
    return fileURLToPath(source);
  }
  if (/^[a-z][\w+.-]*:/i.test(source)) {
    return source;
  }
  let decoded = source;
  try {
    decoded = decodeURIComponent(source);
  } catch {
    // A `%` that isn't an escape is part of the name.
  }
  return resolve(loaded.folder, loaded.sourceRoot, decoded);
}

/**
 * Reads the maps for {@link loadBuildSourceMaps}, which makes sure only one
 * error's are read at a time.
 *
 * @param positions - The places the stack's frames name.
 * @param root - The app's folder.
 * @param limits - How much may be read.
 * @returns The mapper.
 */
async function readSourceMaps(
  positions: CodePosition[],
  root: string,
  limits: SourceMapLimits,
): Promise<PositionMapper> {
  const files = [
    ...new Set(positions.flatMap((position) => buildFile(position.file, root) ?? [])),
  ].slice(0, limits.maps);
  const sizes = await Promise.all(
    files.map((file) =>
      stat(`${file}.map`).then(
        // Only a file: never a folder, a device or a pipe that happens to have the name.
        (stats) => (stats.isFile() ? stats.size : undefined),
        () => undefined,
      ),
    ),
  );
  let budget = limits.bytes;
  const chosen = files.filter((_, index) => {
    const size = sizes[index];
    if (size === undefined || size > budget) {
      return false;
    }
    budget -= size;
    return true;
  });
  const loaded = new Map<string, LoadedSourceMap>();
  const maps = await Promise.all(chosen.map((file) => readSourceMap(file)));
  chosen.forEach((file, index) => {
    const map = maps[index];
    if (map) {
      loaded.set(file, map);
    }
  });

  return (position) => {
    const file = buildFile(position.file, root);
    const map = file === undefined ? undefined : loaded.get(file);
    if (!map) {
      return undefined;
    }
    try {
      // `findEntry` gives the nearest mapping before the place, even from an earlier line or
      // another source: only one on the place's own line says where it came from.
      const entry = map.map.findEntry(position.line - 1, position.column - 1);
      if (
        !('originalSource' in entry) ||
        typeof entry.originalSource !== 'string' ||
        entry.generatedLine !== position.line - 1
      ) {
        return undefined;
      }
      return {
        file: sourcePath(entry.originalSource, map),
        line: entry.originalLine + 1,
        column: entry.originalColumn + 1,
      };
    } catch {
      // A source no path can be made of (`file://host/…`) leaves this frame at the chunk.
      return undefined;
    }
  };
}

/**
 * Reads the source maps of the chunks the places are in and gives a mapper
 * that finds where each place came from: only chunks under `.next/server`,
 * in the order the frames name them, as many as the limits allow (a map too
 * large for what's left is skipped), all within the one error, and none
 * while another error's maps are being read.
 *
 * @param positions - The places the stack's frames name.
 * @param root - The app's folder, e.g. `process.cwd()`.
 * @param limits - How much may be read; the defaults, unless a test sets less.
 * @returns The mapper, which knows nothing of a place whose map wasn't read.
 */
export async function loadBuildSourceMaps(
  positions: CodePosition[],
  root: string,
  limits: SourceMapLimits = { maps: MAX_SOURCE_MAPS, bytes: MAX_SOURCE_MAP_BYTES },
): Promise<PositionMapper> {
  if (reading) {
    return () => undefined;
  }
  reading = true;
  try {
    return await readSourceMaps(positions, root, limits);
  } finally {
    reading = false;
  }
}
