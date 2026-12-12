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
  changeTimeBodySchema,
  companyHoursSchema,
  companyListSchema,
  entryListSchema,
  loggedTimeSchema,
  logTimeBodySchema,
  meSchema,
  noteBodySchema,
  problemJson,
  raiseBodySchema,
  replyAnswerSchema,
  replyBodySchema,
  requestListSchema,
  requestSchema,
  requestTimeSchema,
  requestTypesSchema,
  solutionBodySchema,
  statusAnswerSchema,
  statusBodySchema,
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
 * @param io - `output` for what the API answers, `input` for a body it takes.
 * @returns Each schema and the components they share.
 */
function jsonSchemas<K extends string>(
  schemas: Record<K, z.ZodType>,
  io: 'input' | 'output' = 'output',
) {
  const components: Record<string, Json> = {};
  const built = Object.fromEntries(
    Object.entries<z.ZodType>(schemas).map(([name, schema]) => {
      const json = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as {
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

/** What each answer of a change is called. */
const ANSWER_TITLES = { '200': 'OK', '201': 'Created', '204': 'No Content' } as const;

/** The header that makes a change sent again count once, on the routes that take it. */
const IDEMPOTENCY_KEY = {
  name: 'Idempotency-Key',
  in: 'header',
  required: false,
  description:
    'Up to 255 visible ASCII characters, new for each change. Sent again with the same body within 24 hours, the change counts once and its first answer comes again, with Idempotent-Replayed: true; with another body, a 422.',
  schema: { type: 'string', minLength: 1, maxLength: 255 },
};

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
    reply: replyAnswerSchema,
    status: statusAnswerSchema,
    loggedTime: loggedTimeSchema,
  });
  // Bodies are described as the API takes them; their components never share a name with
  // an answer's.
  const { built: bodies, components: bodyComponents } = jsonSchemas(
    {
      raise: raiseBodySchema,
      reply: replyBodySchema,
      status: statusBodySchema,
      solution: solutionBodySchema,
      note: noteBodySchema,
      logTime: logTimeBodySchema,
      changeTime: changeTimeBodySchema,
    },
    'input',
  );
  /**
   * The refusals of a route, by status.
   *
   * @param statuses - Which.
   * @returns Each as the shared problem answer.
   */
  const refusals = (statuses: readonly string[]) =>
    Object.fromEntries(
      statuses.map((status) => [status, { $ref: '#/components/responses/Problem' }]),
    );
  /**
   * A route that changes something, with the `write` scope and a body in JSON.
   *
   * @param summary - What it does.
   * @param body - The schema of its body; `null` for a route that takes none.
   * @param answer - What it answers with: its status and schema, if it has one.
   * @param answer.status - The status of a success.
   * @param answer.schema - The schema of its body.
   * @param parameters - Its parameters.
   * @param idempotent - Whether it takes an `Idempotency-Key`.
   * @returns The operation.
   */
  const change = (
    summary: string,
    body: Json,
    answer: { status: '200' | '201' | '204'; schema?: Json },
    parameters: Json[] = [],
    idempotent = false,
  ) => ({
    summary,
    description:
      'Needs a token that may change things (the write scope). Marked “via the API” in the request’s history.',
    security: [{ accessToken: [] }],
    parameters: idempotent ? [...parameters, IDEMPOTENCY_KEY] : parameters,
    ...(body === null
      ? {}
      : { requestBody: { required: true, content: { 'application/json': { schema: body } } } }),
    responses: {
      [answer.status]: {
        description: ANSWER_TITLES[answer.status],
        ...(answer.schema === undefined
          ? {}
          : { content: { 'application/json': { schema: answer.schema } } }),
      },
      ...refusals([
        ...REFUSALS,
        '409',
        // Only a call with a body can send one too large or not in JSON.
        ...(body === null ? [] : ['413', '415']),
        ...(idempotent ? ['422'] : []),
      ]),
    },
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
        ...refusals(REFUSALS),
      },
    },
  });
  const ref = pathParam('ref', 'The request’s number (AD-142 or 142) or ID.');
  const timeId = pathParam('id', 'The logged time’s ID, from /time.');
  return {
    openapi: '3.1.0',
    info: {
      title: 'Adiutor API',
      version: '1',
      description:
        'Read requests, their history, companies, time and reserved hours as the access token’s owner, and, with a token that may change things, raise requests, reply, change statuses, answer solutions, add notes and log time. Make a token on the Security page of your account, and send it as “Authorization: Bearer <token>”.',
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    paths: {
      '/me': read('Who the token acts as, and what it may do', built.me),
      '/request-types': read('Every request type, archived ones too', built.requestTypes),
      '/requests': {
        ...read('A page of the requests the owner may read', built.requests, [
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
          queryParam(
            'tags',
            'Tag keys, comma-separated; a request has every one (the staff only).',
          ),
          queryParam('search', 'Words of the title, or a number.'),
          queryParam('sort', 'activity (default), raised, priority or due.'),
          queryParam('dir', 'asc or desc.', { type: 'string', enum: ['asc', 'desc'] }),
          ...PAGE_PARAMS,
        ]),
        post: change(
          'Raise a request',
          bodies.raise,
          { status: '201', schema: built.request },
          [],
          true,
        ),
      },
      '/requests/{ref}': read('One request', built.request, [ref]),
      '/requests/{ref}/replies': {
        post: change(
          'Reply to a request, with a status or as the solution',
          bodies.reply,
          { status: '201', schema: built.reply },
          [ref],
          true,
        ),
      },
      '/requests/{ref}/status': {
        post: change(
          'Change a request’s status',
          bodies.status,
          { status: '200', schema: built.status },
          [ref],
        ),
      },
      '/requests/{ref}/solution': {
        post: change(
          'Approve or deny the solution a request waits for',
          bodies.solution,
          { status: '200', schema: built.reply },
          [ref],
        ),
      },
      '/requests/{ref}/notes': {
        post: change(
          'Add an internal note (the staff only)',
          bodies.note,
          { status: '201' },
          [ref],
          true,
        ),
      },
      '/requests/{ref}/entries': read(
        'A page of a request’s history, oldest first',
        built.entries,
        [ref, ...PAGE_PARAMS],
      ),
      '/requests/{ref}/time': {
        ...read('The time logged on a request', built.time, [ref]),
        post: change(
          'Log time worked on a request (the staff only)',
          bodies.logTime,
          { status: '201', schema: built.loggedTime },
          [ref],
          true,
        ),
      },
      '/requests/{ref}/time/{id}': {
        patch: change(
          'Correct logged time; what the body leaves out stays as it is',
          bodies.changeTime,
          { status: '200', schema: built.loggedTime },
          [ref, timeId],
        ),
        delete: change('Remove logged time', null, { status: '204' }, [
          ref,
          timeId,
          {
            name: 'version',
            in: 'query',
            required: true,
            description: 'The version the caller read, from /time.',
            schema: { type: 'integer', minimum: 0 },
          },
        ]),
      },
      '/companies': read('A page of companies', built.companies, [
        queryParam('search', 'Words of the name (the staff only).'),
        ...PAGE_PARAMS,
      ]),
      '/companies/{company}/hours': read('A company’s reserved hours', built.hours, [
        pathParam('company', 'The company’s ID or URL name.'),
      ]),
    },
    components: {
      schemas: { ...components, ...bodyComponents },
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
