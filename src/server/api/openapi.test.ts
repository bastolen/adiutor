/**
 * @file Tests for the OpenAPI description (decision 0081): it names every
 * route of the API, each reference leads to a component it holds, and the
 * shared schemas are components.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import openApiDocument from './openapi';

/**
 * Every `$ref` in a document.
 *
 * @param value - Part of it.
 * @returns The references.
 */
function refsIn(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(refsIn);
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    key === '$ref' && typeof inner === 'string' ? [inner] : refsIn(inner),
  );
}

/**
 * The API's routes, as paths of the description: every folder under
 * `src/app/api/v1` with a `route.ts`, but the description itself.
 *
 * @param folder - Where to look.
 * @param prefix - The path so far.
 * @returns The paths.
 */
function routePaths(folder: string, prefix = ''): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) {
      return entry.name === 'route.ts' && prefix !== '' ? [prefix] : [];
    }
    if (entry.name.startsWith('_') || entry.name === 'openapi.json') {
      return [];
    }
    const name = entry.name.replace(/^\[(.+)\]$/, '{$1}');
    return routePaths(path.join(folder, entry.name), `${prefix}/${name}`);
  });
}

describe('openApiDocument', () => {
  const document = openApiDocument('https://adiutor.test');

  it('names every route of the API', () => {
    const routes = routePaths(path.join(process.cwd(), 'src/app/api/v1'));

    expect(Object.keys(document.paths).sort()).toEqual(routes.sort());
    expect(document.servers).toEqual([{ url: 'https://adiutor.test/api/v1' }]);
  });

  it('leads every reference to something it holds', () => {
    const refs = refsIn(document);

    expect(refs.length).toBeGreaterThan(0);
    refs.forEach((ref) => {
      const [, , kind, name] = ref.split('/');
      const held = (document.components as Record<string, Record<string, unknown>>)[kind ?? '']?.[
        name ?? ''
      ];
      expect(held, ref).toBeDefined();
    });
    expect(Object.keys(document.components.schemas)).toEqual(
      expect.arrayContaining([
        'Person',
        'Request',
        'RequestListItem',
        'Entry',
        'Company',
        'Problem',
      ]),
    );
    expect(JSON.stringify(document)).not.toContain('"additionalProperties":false');
  });
});
