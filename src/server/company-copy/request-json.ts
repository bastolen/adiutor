/**
 * @file One request as a copy of a company's data holds it (decision 0102):
 * the API's shapes (`src/server/api/present.ts`), so whoever reads the copy
 * finds what the API's documentation describes, with what the API leaves out
 * and the company sees on the request's page: its deadlines, its logged time
 * and its files, each with its path in the ZIP. It holds only what
 * `getRequest` gave the copy's reader, who is someone at the company.
 */
import { formatRequestNumber } from '@/lib/requests';

import { entryOf, personOf, type PresentContext, requestOf } from '../api';
import type { RequestDetail, RequestEntryView } from '../requests';
import type { NewEntry } from './parts';
import { zipNames } from './zip-path';

/**
 * Writes JSON the way every file in a copy has it: indented, so a person can
 * read it too, and ended with a line break.
 *
 * @param value - What to write.
 * @returns The text.
 */
export function jsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * A request's logged time as its reader sees it.
 *
 * @param time - The request's time view, or `null` while reserved hours are off.
 * @returns What the copy holds of it.
 */
function timeOf(time: RequestDetail['time']) {
  if (time === null) {
    return null;
  }
  if (time.audience === 'company') {
    return {
      countedMinutes: time.countedMinutes,
      entries: time.entries.map((entry) => ({
        id: entry.id,
        day: entry.day,
        worker: personOf(entry.worker),
        minutes: entry.minutes,
        counts: entry.counts,
        description: entry.description,
      })),
    };
  }
  return {
    countedMinutes: time.countedMinutes,
    totalMinutes: time.totalMinutes,
    entries: time.entries.map((entry) => ({
      id: entry.id,
      day: entry.day,
      worker: personOf(entry.worker),
      minutes: entry.minutes,
      roundedMinutes: entry.roundedMinutes,
      counts: entry.counts,
      shown: entry.shown,
      description: entry.description,
    })),
  };
}

/**
 * Turns a request into its files in the copy: `request.json`, and each
 * attached file under its own name.
 *
 * @param context - Where links point, and the numbers' prefix.
 * @param request - The request, as the copy's reader gets it.
 * @param entries - Its whole conversation, the oldest first.
 * @param companyId - The company the copy is of: a link to a request of another company, or an
 *   internal one, which only the staff's copy has, names its number alone (decision 0103).
 * @returns The entries for the ZIP.
 */
export default function requestEntries(
  context: PresentContext,
  request: RequestDetail,
  entries: readonly RequestEntryView[],
  companyId: string,
): NewEntry[] {
  const folder = `requests/${formatRequestNumber(context.prefix, request.number)}`;
  const names = zipNames(request.files.map(({ name }) => name));
  const files = request.files.map((file, index) => ({
    id: file.id,
    entryId: file.entry?.id ?? null,
    size: file.size,
    name: file.name,
    path: `files/${names[index] ?? file.id}`,
  }));
  /**
   * The files of one text.
   *
   * @param entryId - The reply, or `null` for the description.
   * @returns Their names, sizes and paths, from the request's folder.
   */
  const filesOf = (entryId: string | null) =>
    files
      .filter((file) => file.entryId === entryId)
      .map(({ name, size, path }) => ({ name, size, path }));

  /**
   * Whether a request an entry names isn't this company's: only the staff's reader learns its
   * company, and the company's reader is named only requests of its own.
   *
   * @param related - The request the entry names.
   * @param related.companyId - Its company, when the reader learns it.
   * @returns Whether to name it by its number alone.
   */
  const outside = (related: { companyId?: string | null }) =>
    related.companyId !== undefined && related.companyId !== companyId;
  const { time } = request;
  const json = {
    ...requestOf(context, { ...request, links: null }),
    // Only in the staff's copy: another company's or an internal request by its number alone.
    ...(request.links !== null && {
      links: request.links.map((link) => {
        const reference = formatRequestNumber(context.prefix, link.number);
        return link.companyId === companyId
          ? { number: link.number, reference, title: link.title, status: link.status }
          : { number: link.number, reference };
      }),
    }),
    reopenedAt: request.reopenedAt?.toISOString() ?? null,
    files: filesOf(null),
    sla: request.deadlines.slaName,
    deadlines: request.deadlines.deadlines.map((deadline) => ({
      kind: deadline.kind,
      status: deadline.status,
      targetMinutes: deadline.targetMinutes,
      dueAt: deadline.dueAt?.toISOString() ?? null,
      remainingSeconds: deadline.remainingSeconds,
      decidedAt: deadline.decidedAt?.toISOString() ?? null,
    })),
    // The view of the time its reader has: the company's, or for the staff's copy the staff's,
    // without earlier versions of an entry. Every entry is also in `time.csv`.
    time: timeOf(time),
    entries: entries.map((entry) => ({
      ...entryOf(context, {
        ...entry,
        related: entry.related && outside(entry.related) ? null : entry.related,
      }),
      ...(entry.related &&
        outside(entry.related) && {
          related: {
            number: entry.related.number,
            reference: formatRequestNumber(context.prefix, entry.related.number),
          },
        }),
      files: filesOf(entry.id),
    })),
  };
  return [
    { path: `${folder}/request.json`, content: jsonFile(json) },
    ...files.map(({ id, size, path }) => ({ path: `${folder}/${path}`, attachmentId: id, size })),
  ];
}
