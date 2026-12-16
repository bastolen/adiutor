/**
 * @file Catches two queries at once on one database connection, for the
 * integration tests (`tests/integration/setup.ts` fails the test that did it).
 *
 * A transaction holds one connection, which runs one query at a time, so
 * `Promise.all` of queries on a `tx` (or on a helper's `db` that a transaction
 * passed in) only queues them in pg. pg 8 warns about that once per process,
 * and only from the third query ("Calling client.query() when the client is
 * already executing a query is deprecated"); pg 9 refuses the second. This
 * notes every query a connection is given while another is still running or
 * waiting on it, from the second, with the stack it was started from. The
 * query still runs as before, so a transaction is never left half done by the
 * check itself.
 */
import { Client } from 'pg';

/**
 * Where the original `Client.prototype.query` is kept once it's wrapped.
 * Vitest runs the setup again for every test file, and files that share a
 * process (`isolate: false`) share pg's `Client`: a new wrapper goes over the
 * original, never over the previous file's wrapper.
 */
const ORIGINAL_QUERY = Symbol.for('adiutor.tests.originalClientQuery');

/**
 * How many frames a stack is taken with (Node takes 10 by default): enough
 * to get past pg's and Drizzle's own to the code that started the query.
 */
const STACK_FRAMES = 30;

/** `Client.prototype.query` with its overloads set aside: the wrapper passes every call on. */
type AnyQuery = (this: Client, ...args: unknown[]) => unknown;

/**
 * Whether a connection already has a query running or waiting: pg 8's own
 * state (`_activeQuery`, `_queryQueue`), the one its warning reads. A pipeline
 * connection sends queries side by side on purpose, so it never counts.
 *
 * @param client - The connection a query is given to.
 * @returns Whether it's busy.
 */
function isBusy(client: Client): boolean {
  const active: unknown = Reflect.get(client, '_activeQuery');
  const waiting: unknown = Reflect.get(client, '_queryQueue');
  if (!Array.isArray(waiting)) {
    throw new Error(
      'pg no longer keeps its queries in `_queryQueue`: update tests/database/one-query-at-a-time.ts.',
    );
  }
  return Reflect.get(client, 'pipeline') !== true && (Boolean(active) || waiting.length > 0);
}

/**
 * Where a query was started from: the frames of the current stack that are
 * the project's own (not pg's, Drizzle's, Vitest's or Node's, nor this file).
 *
 * @returns The frames, one per line, as Node writes them.
 */
function projectFrames(): string {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_FRAMES;
  const { stack = '' } = new Error('A second query on a busy connection');
  Error.stackTraceLimit = limit;
  const frames = stack
    .split('\n')
    .filter(
      (line) =>
        line.trimStart().startsWith('at ') &&
        !/node_modules|node:internal|one-query-at-a-time/.test(line),
    );
  return frames.length > 0 ? frames.join('\n') : stack;
}

/**
 * Starts noting queries given to a busy connection, in this process, until
 * the next call replaces the wrapper.
 *
 * @returns A function that hands over where each query noted since it was
 *   last called was started from (each once), and forgets them.
 */
export default function watchForOverlappingQueries(): () => string[] {
  const { prototype } = Client;
  const kept: unknown = Reflect.get(prototype, ORIGINAL_QUERY);
  const original = (kept ?? Reflect.get(prototype, 'query')) as AnyQuery;
  Reflect.set(prototype, ORIGINAL_QUERY, original);
  const noted: string[] = [];
  /**
   * Notes a query started while its connection is busy, then runs it.
   *
   * @param args - The query, as `pg` takes it.
   * @returns What `pg` returns for it.
   */
  function query(this: Client, ...args: unknown[]): unknown {
    if (isBusy(this)) {
      noted.push(projectFrames());
    }
    return original.apply(this, args);
  }
  Reflect.set(prototype, 'query', query);
  return () => noted.splice(0);
}
