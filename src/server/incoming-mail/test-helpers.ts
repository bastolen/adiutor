/**
 * @file What the tests of mails held to raise requests (decision 0075)
 * share: a mail to the plain support address, written as a mail app would,
 * and the file it may hold.
 */
import { randomUUID } from 'node:crypto';

/** A one-pixel PNG, a file every check of an upload passes. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A file a mail holds. */
export interface PlainMailFile {
  /** Its name. */
  name: string;
  /** Its content type. */
  type: string;
  /** Its bytes. */
  content: Uint8Array;
}

/**
 * Writes a mail to the plain support address, as a mail app would send it.
 *
 * @param options - What it holds.
 * @param options.from - Its sender's address.
 * @param options.subject - Its subject; `null` for none.
 * @param options.text - Its text.
 * @param options.headers - Headers to add, e.g. `Auto-Submitted`.
 * @param options.messageId - Its `Message-ID`: a new one when left out.
 * @param options.files - Its files.
 * @returns The mail.
 */
export function plainMail(options: {
  from: string;
  subject?: string | null;
  text?: string;
  headers?: string[];
  messageId?: string;
  files?: PlainMailFile[];
}): Buffer {
  const text = [
    'Content-Type: text/plain; charset=utf-8',
    '',
    options.text ?? 'The printer on the second floor jams on every second page.',
  ];
  const body = options.files
    ? [
        'Content-Type: multipart/mixed; boundary="mixed"',
        '',
        '--mixed',
        ...text,
        ...options.files.flatMap((file) => [
          '--mixed',
          `Content-Type: ${file.type}`,
          `Content-Disposition: attachment; filename="${file.name}"`,
          'Content-Transfer-Encoding: base64',
          '',
          Buffer.from(file.content).toString('base64'),
        ]),
        '--mixed--',
      ]
    : text;
  const subject = options.subject === undefined ? 'The printer jams' : options.subject;
  return Buffer.from(
    [
      `From: Casey Client <${options.from}>`,
      'To: support@adiutor.test',
      ...(subject === null ? [] : [`Subject: ${subject}`]),
      `Message-ID: ${options.messageId ?? `<${randomUUID()}@mail.adiutor.test>`}`,
      ...(options.headers ?? []),
      'MIME-Version: 1.0',
      ...body,
    ].join('\r\n'),
  );
}
