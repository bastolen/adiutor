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
 * Turns a request into its files in the copy: `request.json`, and each
 * attached file under its own name.
 *
 * @param context - Where links point, and the numbers' prefix.
 * @param request - The request, as the copy's reader gets it.
 * @param entries - Its whole conversation, the oldest first.
 * @returns The entries for the ZIP.
 */
export default function requestEntries(
  context: PresentContext,
  request: RequestDetail,
  entries: readonly RequestEntryView[],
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

  const { time } = request;
  const json = {
    ...requestOf(context, request),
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
    // Only the company's view of the time: the staff's never reaches this reader.
    time:
      time?.audience === 'company'
        ? {
            countedMinutes: time.countedMinutes,
            entries: time.entries.map((entry) => ({
              id: entry.id,
              day: entry.day,
              worker: personOf(entry.worker),
              minutes: entry.minutes,
              counts: entry.counts,
              description: entry.description,
            })),
          }
        : null,
    entries: entries.map((entry) => ({ ...entryOf(context, entry), files: filesOf(entry.id) })),
  };
  return [
    { path: `${folder}/request.json`, content: jsonFile(json) },
    ...files.map(({ id, size, path }) => ({ path: `${folder}/${path}`, attachmentId: id, size })),
  ];
}
