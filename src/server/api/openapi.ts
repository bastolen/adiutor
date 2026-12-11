/**
 * @file The OpenAPI 3.1 description of the API (decision 0081), built from
 * the zod schemas the routes' answers are checked against, so it describes
 * what the API really answers. A schema with an `id` becomes a shared
 * component. Objects don't forbid other properties: a later version may add
 * some, and a tool should ignore what it doesn't know.
 */
import { z } from 'zod';

import {
  DEFAULT_REQUEST_STATUS_FILTER,
  REQUEST_STATUS_FILTERS,
  REQUEST_STATUSES,
} from '@/lib/requests';
import { PAGE_SIZES } from '@/lib/tables/table-state';

import {
  companyHoursSchema,
  companyListSchema,
  entryListSchema,
  meSchema,
  problemJson,
  requestListSchema,
  requestSchema,
  requestTimeSchema,
  requestTypesSchema,
} from './schemas';

/** A JSON value of a schema. */
type Json = unknown;

/** Where shared components are referred to. */
const COMPONENTS = '#/components/schemas/';

/**
 * Rewrites a schema for the description: references to shared components,
 * and no `$schema`, `$defs` or `additionalProperties: false`.
 *
 * @param value - Part of a schema.
 * @returns The part rewritten.
 */
function rewrite(value: Json): Json {
  if (Array.isArray(value)) {
    return value.map(rewrite);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key, inner]) =>
          key !== '$schema' &&
          key !== '$defs' &&
          !(key === 'additionalProperties' && inner === false),
      )
      .map(([key, inner]) => [
        key,
        key === '$ref' && typeof inner === 'string'
          ? inner.replace('#/$defs/', COMPONENTS)
          : rewrite(inner),
      ]),
  );
}

/**
 * Turns the schemas into JSON Schema, collecting the shared components.
 *
 * @param schemas - The schemas, by name.
 * @returns Each schema and the components they share.
 */
function jsonSchemas<K extends string>(schemas: Record<K, z.ZodType>) {
  const components: Record<string, Json> = {};
  const built = Object.fromEntries(
    Object.entries<z.ZodType>(schemas).map(([name, schema]) => {
      const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as {
        $defs?: Record<string, Json>;
        id?: string;
      };
      Object.entries(json.$defs ?? {}).forEach(([id, def]) => {
        components[id] = rewrite(def);
      });
      return [name, rewrite(json)];
    }),
  ) as Record<K, Json>;
  return { built, components };
}

/**
 * A path parameter.
 *
 * @param name - Its name.
 * @param description - What it is.
 * @returns The parameter.
 */
function pathParam(name: string, description: string) {
  return { name, in: 'path', required: true, description, schema: { type: 'string' } };
}

/**
 * A query parameter.
 *
 * @param name - Its name.
 * @param description - What it is.
 * @param schema - Its JSON Schema.
 * @returns The parameter.
 */
function queryParam(name: string, description: string, schema: Json = { type: 'string' }) {
  return { name, in: 'query', required: false, description, schema };
}

/** The parameters of a page. */
const PAGE_PARAMS = [
  queryParam('page', 'Which page, from 1.', { type: 'integer', minimum: 1, default: 1 }),
  queryParam('pageSize', 'How many items a page holds.', { type: 'integer', enum: PAGE_SIZES }),
];

/** The refusals any route can answer with. */
const REFUSALS = ['400', '401', '403', '404', '429'] as const;

/**
 * Builds the description.
 *
 * @param baseUrl - Adiutor's address, without a trailing slash.
 * @returns The OpenAPI document.
 */
export default function openApiDocument(baseUrl: string) {
  const { built, components } = jsonSchemas({
    me: meSchema,
    requestTypes: requestTypesSchema,
    requests: requestListSchema,
    request: requestSchema,
    entries: entryListSchema,
    time: requestTimeSchema,
    companies: companyListSchema,
    hours: companyHoursSchema,
    problem: problemJson,
  });
  /**
   * A route that reads.
   *
   * @param summary - What it gives.
   * @param answer - The schema of its answer.
   * @param parameters - Its parameters.
   * @returns The operation.
   */
  const read = (summary: string, answer: Json, parameters: Json[] = []) => ({
    get: {
      summary,
      security: [{ accessToken: [] }],
      parameters,
      responses: {
        200: { description: 'OK', content: { 'application/json': { schema: answer } } },
        ...Object.fromEntries(
          REFUSALS.map((status) => [status, { $ref: '#/components/responses/Problem' }]),
        ),
      },
    },
  });
  const ref = pathParam('ref', 'The request’s number (AD-142 or 142) or ID.');
  return {
    openapi: '3.1.0',
    info: {
      title: 'Adiutor API',
      version: '1',
      description:
        'Read requests, their history, companies, time and reserved hours as the access token’s owner. Make a token on the Security page of your account, and send it as “Authorization: Bearer <token>”.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    paths: {
      '/me': read('Who the token acts as, and what it may do', built.me),
      '/request-types': read('Every request type, archived ones too', built.requestTypes),
      '/requests': read('A page of the requests the owner may read', built.requests, [
        queryParam('status', 'Which statuses, as the list’s filter.', {
          type: 'string',
          enum: REQUEST_STATUS_FILTERS,
          default: DEFAULT_REQUEST_STATUS_FILTER,
        }),
        queryParam('only', 'One status only.', { type: 'string', enum: REQUEST_STATUSES }),
        queryParam('company', 'A company’s ID or URL name.'),
        queryParam('type', 'A request type’s key.'),
        queryParam('priority', 'A priority (the staff only).'),
        queryParam('assignee', 'Who it is assigned to.'),
        queryParam('deadline', 'Which deadline it is up against (the staff only).'),
        queryParam('tags', 'Tag keys, comma-separated; a request has every one (the staff only).'),
        queryParam('search', 'Words of the title, or a number.'),
        queryParam('sort', 'activity (default), raised, priority or due.'),
        queryParam('dir', 'asc or desc.', { type: 'string', enum: ['asc', 'desc'] }),
        ...PAGE_PARAMS,
      ]),
      '/requests/{ref}': read('One request', built.request, [ref]),
      '/requests/{ref}/entries': read(
        'A page of a request’s history, oldest first',
        built.entries,
        [ref, ...PAGE_PARAMS],
      ),
      '/requests/{ref}/time': read('The time logged on a request', built.time, [ref]),
      '/companies': read('A page of companies', built.companies, [
        queryParam('search', 'Words of the name (the staff only).'),
        ...PAGE_PARAMS,
      ]),
      '/companies/{company}/hours': read('A company’s reserved hours', built.hours, [
        pathParam('company', 'The company’s ID or URL name.'),
      ]),
    },
    components: {
      schemas: components,
      securitySchemes: {
        accessToken: { type: 'http', scheme: 'bearer', description: 'An access token (ad_…).' },
      },
      responses: {
        Problem: {
          description: 'A refusal (RFC 9457).',
          content: { 'application/problem+json': { schema: built.problem } },
        },
      },
    },
  };
}
