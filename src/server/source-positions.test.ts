/**
 * @file Tests for reading the build's source maps for a stored stack
 * (`source-positions.ts`), on a small build in a temporary folder.
 * @vitest-environment node
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadBuildSourceMaps } from './source-positions';

// Its real path, as the stack names files (on macOS the temporary folder is behind a link).
const root = realpathSync(mkdtempSync(join(tmpdir(), 'adiutor-source-positions-')));
const chunks = join(root, '.next', 'server', 'chunks');

/** Line 1 maps to line 1 of the source, line 2 to line 2 (`AACA`: one line further down). */
const MAPPINGS = 'AAAA;AACA';

/**
 * Writes a file with its source map next to it.
 *
 * @param file - The file.
 * @param map - Its map, or text that isn't one.
 */
function withMap(file: string, map: object | string): void {
  writeFileSync(file, '');
  writeFileSync(`${file}.map`, typeof map === 'string' ? map : JSON.stringify(map));
}

/**
 * A map with one source, as Turbopack writes it.
 *
 * @param source - The source, as the map names it.
 * @returns The map.
 */
function mapOf(source: string): object {
  return {
    version: 3,
    sources: [source],
    sourcesContent: ['export const secret = 1;'],
    names: [],
    mappings: MAPPINGS,
  };
}

beforeAll(() => {
  mkdirSync(chunks, { recursive: true });
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'src'));
  // Relative to the map's folder, with `(app)` written as an address.
  withMap(join(chunks, 'page.js'), mapOf('../../../src/app/%28app%29/page.tsx'));
  withMap(join(chunks, 'shared.js'), mapOf('turbopack:///[project]/src/server/audit.ts'));
  withMap(join(chunks, 'index.js'), {
    version: 3,
    sections: [
      { offset: { line: 0, column: 0 }, map: mapOf('../../../src/a.ts') },
      { offset: { line: 5, column: 0 }, map: mapOf('../../../src/b.ts') },
    ],
  });
  withMap(join(chunks, 'broken.js'), '{');
  withMap(join(chunks, 'hosted.js'), mapOf('file://host/src/x.ts'));
  writeFileSync(join(chunks, 'folder.js'), '');
  mkdirSync(join(chunks, 'folder.js.map'));
  withMap(join(chunks, 'other.js'), '{}');
  writeFileSync(join(chunks, 'unmapped.js'), '');
  // A job under tsx names its `.ts` files, already the source; a script isn't the build.
  withMap(join(root, 'src', 'job.ts'), mapOf('job.ts'));
  withMap(join(root, 'scripts', 'run.js'), mapOf('run.ts'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * A place on line 2 of a file.
 *
 * @param file - The file.
 * @returns The place.
 */
function line2(file: string) {
  return { file, line: 2, column: 1 };
}

describe('loadBuildSourceMaps', () => {
  it('finds where a place in a chunk came from, as a path, by its path or address', async () => {
    const page = join(chunks, 'page.js');
    const mapPosition = await loadBuildSourceMaps([line2(page)], root);

    const expected = { file: join(root, 'src', 'app', '(app)', 'page.tsx'), line: 2, column: 1 };
    expect(mapPosition(line2(page))).toEqual(expected);
    expect(mapPosition(line2(pathToFileURL(page).href))).toEqual(expected);
  });

  it('keeps a source with a scheme as it is, and reads an index map', async () => {
    const shared = join(chunks, 'shared.js');
    const index = join(chunks, 'index.js');
    const mapPosition = await loadBuildSourceMaps([line2(shared), line2(index)], root);

    expect(mapPosition(line2(shared))?.file).toBe('turbopack:///[project]/src/server/audit.ts');
    expect(mapPosition({ file: index, line: 6, column: 1 })?.file).toBe(join(root, 'src', 'b.ts'));
  });

  it('reads no map outside the build’s server folder', async () => {
    const files = [join(root, 'src', 'job.ts'), join(root, 'scripts', 'run.js')];
    const mapPosition = await loadBuildSourceMaps(files.map(line2), root);

    files.forEach((file) => expect(mapPosition(line2(file))).toBeUndefined());
  });

  it('knows nothing of a place on a line without a mapping', async () => {
    const page = join(chunks, 'page.js');
    const mapPosition = await loadBuildSourceMaps([line2(page)], root);

    // Past the last mapping: the nearest one before it is on another line, so it says nothing.
    expect(mapPosition({ file: page, line: 5, column: 1 })).toBeUndefined();
  });

  it('leaves a place as it is when its map is missing, broken, not a map or not a file', async () => {
    const files = ['unmapped.js', 'broken.js', 'other.js', 'folder.js'].map((name) =>
      join(chunks, name),
    );
    const mapPosition = await loadBuildSourceMaps(files.map(line2), root);

    files.forEach((file) => expect(mapPosition(line2(file))).toBeUndefined());
  });

  it('leaves a frame whose source names no path as it is, and maps the others', async () => {
    const hosted = join(chunks, 'hosted.js');
    const page = join(chunks, 'page.js');
    const mapPosition = await loadBuildSourceMaps([line2(hosted), line2(page)], root);

    expect(mapPosition(line2(hosted))).toBeUndefined();
    expect(mapPosition(line2(page))).toBeDefined();
  });

  it('reads one error’s maps at a time: another error meanwhile keeps its frames', async () => {
    const page = join(chunks, 'page.js');

    const [first, meanwhile] = await Promise.all([
      loadBuildSourceMaps([line2(page)], root),
      loadBuildSourceMaps([line2(page)], root),
    ]);

    expect(first(line2(page))).toBeDefined();
    expect(meanwhile(line2(page))).toBeUndefined();
    expect((await loadBuildSourceMaps([line2(page)], root))(line2(page))).toBeDefined();
  });

  it('reads no more maps, and no more bytes, than the limits allow', async () => {
    const page = join(chunks, 'page.js');
    const shared = join(chunks, 'shared.js');

    const oneMap = await loadBuildSourceMaps([line2(page), line2(shared)], root, {
      maps: 1,
      bytes: 1_000_000,
    });
    expect(oneMap(line2(page))).toBeDefined();
    expect(oneMap(line2(shared))).toBeUndefined();

    const fewBytes = await loadBuildSourceMaps([line2(page)], root, { maps: 4, bytes: 10 });
    expect(fewBytes(line2(page))).toBeUndefined();
  });
});
