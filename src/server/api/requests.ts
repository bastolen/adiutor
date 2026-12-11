/**
 * @file What the API reads of requests (decision 0081): the list, one
 * request and its history, each through the request services, so the token's
 * owner sees exactly what their pages show them, and nothing only the staff
 * see unless they're the staff. The list takes the list page's filters as
 * query parameters; the history comes in pages of every entry the reader may
 * see, oldest first, whatever view they chose on the page.
 */
import type { z } from 'zod';

import { parseRequestReference, parseTagFilter } from '@/lib/requests';
import { PAGE_SIZES, type PageSize, type SortDirection } from '@/lib/tables/table-state';
import type { StaffRequestSort } from '@/lib/tables/tables';
import { idSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import { getRequest, listRequests } from '../requests';
import { entryOf, listItemOf, type PresentContext, requestOf } from './present';
import type { entryListSchema, requestListSchema, requestSchema } from './schemas';

/** The most pages a list can have, as the pages allow. */
const MAX_PAGE = 999_999;

/** A page asked for. */
interface PageAsked {
  /** Which page, from 1. */
  page: number;
  /** How many items a page holds. */
  pageSize: PageSize;
}

/**
 * Reads the page asked for from a call's query.
 *
 * @param params - The query.
 * @param defaultSize - The page size when none is given.
 * @returns The page.
 * @throws {ServiceError} `invalid` for a page or size that isn't one.
 */
export function pageAsked(params: URLSearchParams, defaultSize: PageSize): PageAsked {
  const pageText = params.get('page') ?? '1';
  const sizeText = params.get('pageSize') ?? String(defaultSize);
  const page = /^[1-9]\d{0,5}$/.test(pageText) ? Number(pageText) : NaN;
  const pageSize = PAGE_SIZES.find((size) => String(size) === sizeText);
  if (!Number.isSafeInteger(page) || page > MAX_PAGE || pageSize === undefined) {
    throw new ServiceError('invalid', 'errors.api.page');
  }
  return { page, pageSize };
}

/** The query parameters of the list of requests, which its pages' links keep. */
const LIST_PARAMS = [
  'search',
  'status',
  'only',
  'company',
  'type',
  'priority',
  'assignee',
  'deadline',
  'tags',
  'sort',
  'dir',
] as const;

/**
 * The links of a page: the call's path on Adiutor's own address (never the
 * host the call came in on), with the known parameters it was given and
 * only its page changed.
 *
 * @param baseUrl - Adiutor's address, without a trailing slash.
 * @param url - The call's address.
 * @param known - The parameters the links keep, besides the page.
 * @param asked - The page.
 * @param total - How many items there are in all.
 * @returns The links.
 */
export function pageLinks(
  baseUrl: string,
  url: URL,
  known: readonly string[],
  asked: PageAsked,
  total: number,
) {
  /**
   * The address of a page.
   *
   * @param page - Which.
   * @returns Its address.
   */
  const linkTo = (page: number) => {
    const link = new URL(`${baseUrl}${url.pathname}`);
    known.forEach((name) => {
      const value = url.searchParams.get(name);
      if (value !== null) {
        link.searchParams.set(name, value);
      }
    });
    link.searchParams.set('page', String(page));
    link.searchParams.set('pageSize', String(asked.pageSize));
    return link.toString();
  };
  const last = Math.max(1, Math.ceil(total / asked.pageSize));
  return {
    self: linkTo(asked.page),
    next: asked.page < last ? linkTo(asked.page + 1) : null,
    prev: asked.page > 1 ? linkTo(Math.min(asked.page - 1, last)) : null,
  };
}

/**
 * Where the answers' links point.
 *
 * @param ctx - Service context.
 * @returns The context.
 */
async function presentContext(ctx: ServiceContext): Promise<PresentContext> {
  return { baseUrl: ctx.baseUrl.replace(/\/$/, ''), prefix: await getRequestPrefix(ctx.db) };
}

/**
 * Lists the requests the caller may read, filtered and sorted as the list
 * page does: `status` (open, closed, all…), `only` (one status), `company`,
 * `type`, `priority`, `assignee`, `deadline`, `tags` (keys, comma-separated),
 * `search`, `sort`, `dir`, `page` and `pageSize`. A filter the list doesn't
 * know is left out, as on the page.
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param url - The call's address, with its query.
 * @returns The page.
 */
export async function readRequestList(
  ctx: ServiceContext,
  actor: Actor,
  url: URL,
): Promise<z.input<typeof requestListSchema>> {
  const params = url.searchParams;
  const asked = pageAsked(params, 25);
  /**
   * One query parameter.
   *
   * @param name - Its name.
   * @returns Its value, or `undefined`.
   */
  const param = (name: string) => params.get(name) ?? undefined;
  const [listed, context] = await Promise.all([
    listRequests(ctx, actor, {
      search: param('search'),
      status: param('status'),
      only: param('only'),
      company: param('company'),
      type: param('type'),
      priority: param('priority'),
      assignee: param('assignee'),
      deadline: param('deadline'),
      tags: parseTagFilter(param('tags')),
      // Checked by the list, which falls back on its default for anything else.
      sort: param('sort') as StaffRequestSort | undefined,
      dir: param('dir') as SortDirection | undefined,
      page: asked.page,
      size: asked.pageSize,
    }),
    presentContext(ctx),
  ]);
  return {
    data: listed.items.map((item) => listItemOf(context, item)),
    page: listed.page,
    pageSize: listed.size,
    total: listed.total,
    links: pageLinks(
      context.baseUrl,
      url,
      LIST_PARAMS,
      { page: listed.page, pageSize: listed.size },
      listed.total,
    ),
  };
}

/**
 * Turns a request's reference as a call gives it into what the request
 * services find a request by: an ID stays as it is, a number with or without
 * the staff's current prefix (`AD-142`, `142`) becomes the number, and
 * anything else stays as it is, which finds no request.
 *
 * @param ctx - Service context.
 * @param ref - The reference.
 * @returns The ID or the number.
 */
export async function requestRefOf(ctx: ServiceContext, ref: string): Promise<string> {
  if (idSchema.safeParse(ref).success) {
    return ref;
  }
  const number = parseRequestReference(ref.trim(), await getRequestPrefix(ctx.db));
  return number === null ? ref : String(number);
}

/**
 * Reads one request.
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param ref - Its number (`AD-142` or `142`) or ID.
 * @returns The request.
 * @throws {ServiceError} `not_found` if it doesn't exist or the caller may not read it.
 */
export async function readRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<z.input<typeof requestSchema>> {
  const [found, context] = await Promise.all([
    getRequest(ctx, actor, await requestRefOf(ctx, ref), { window: { offset: 0, limit: 0 } }),
    presentContext(ctx),
  ]);
  return { data: requestOf(context, found) };
}

/**
 * Reads a page of a request's history: every entry the caller may see,
 * oldest first (`page`, `pageSize`).
 *
 * @param ctx - Service context.
 * @param actor - The caller.
 * @param ref - The request's number or ID.
 * @param url - The call's address, with its query.
 * @returns The page.
 * @throws {ServiceError} `not_found` if it doesn't exist or the caller may not read it.
 */
export async function readRequestEntries(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  url: URL,
): Promise<z.input<typeof entryListSchema>> {
  const asked = pageAsked(url.searchParams, 50);
  const [found, context] = await Promise.all([
    getRequest(ctx, actor, await requestRefOf(ctx, ref), {
      window: { offset: (asked.page - 1) * asked.pageSize, limit: asked.pageSize },
    }),
    presentContext(ctx),
  ]);
  const total = found.entries.length + found.earlierEntries;
  return {
    data: found.entries.map((entry) => entryOf(context, entry)),
    page: asked.page,
    pageSize: asked.pageSize,
    total,
    links: pageLinks(context.baseUrl, url, [], asked, total),
  };
}
