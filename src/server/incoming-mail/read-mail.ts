/**
 * @file Reads a mail from the mailbox replies by email are read from
 * (mailparser): what it answers, who sent it, where it went, the headers that
 * tell a machine sent it, its text (the plain-text part, or its HTML as text
 * when it has none) and its files (`isReplyFile`: what the person attached,
 * and the images shown in what they wrote). The source is at most
 * `MAIL_MAX_BYTES` (the mailbox drivers read no more), and the parser is told
 * to skip what isn't needed (image links in the HTML, HTML of the text,
 * checksums, the mails attached to it, which stay files). Nothing of it is
 * logged.
 */
import { type AddressObject, type EmailAddress, simpleParser } from 'mailparser';

import {
  isReplyFile,
  MAX_MAIL_FILES,
  type MailHeaders,
  mailFileName,
  mailHtmlImages,
} from '@/lib/incoming-mail';

/** A file of a mail: one the person attached, or an image shown in what they wrote. */
export interface MailFile {
  /** Its name, as `mailFileName` cleans it. */
  name: string;
  /** Its `Content-ID`, which a mail app's placeholder in the text names, when it has one. */
  cid: string | null;
  /** Its bytes. */
  content: Buffer;
}

/** A mail, as the rules for replies by email need it. */
export interface ReadMail {
  /** Its own `Message-ID`, when it has one. */
  messageId: string | null;
  /**
   * The `Message-ID` of the email it answers directly, when it names one: its
   * `In-Reply-To`, else the newest of its `References`. The older ones are
   * left out: they name emails further up a thread, which a forwarded or
   * copied mail carries along.
   */
  answers: string[];
  /** Its sender's address, when it has one `From` line naming exactly one. */
  from: string | null;
  /** Its subject, decoded; `null` without one. */
  subject: string | null;
  /** The addresses it went to: `To`, `Cc`, `Delivered-To`, `X-Original-To` and `Envelope-To`. */
  recipients: string[];
  /** The headers that tell a machine sent it (`isAutomaticMail`), and those it went to. */
  headers: MailHeaders;
  /** Its text, its lines ending in `\n`; empty when it has none. */
  text: string;
  /** Its files, the first `MAX_MAIL_FILES`, in the order the mail holds them. */
  files: MailFile[];
  /** How many files it holds past those. */
  moreFiles: number;
}

/**
 * The longest HTML part turned into text, in characters: an HTML-only reply
 * is far shorter, and a longer one would only make the job slow.
 */
const HTML_MAX_LENGTH = 2_000_000;

/** What the parser skips: nothing read from a reply needs it. */
const PARSER_OPTIONS = {
  skipImageLinks: true,
  keepCidLinks: true,
  skipTextToHtml: true,
  skipTextLinks: true,
  checksumAlgo: false,
  ignoreEmbedded: true,
  maxHtmlLengthToParse: HTML_MAX_LENGTH,
} as const;

/** The headers read as they were written, by their lowercase name. */
const RAW_HEADERS: ReadonlySet<string> = new Set([
  'auto-submitted',
  'precedence',
  'x-autoreply',
  'x-autorespond',
  'list-id',
  'return-path',
  'content-type',
  'delivered-to',
  'x-original-to',
  'envelope-to',
]);

/** The headers that name an address the mail was delivered to. */
const DELIVERY_HEADERS = ['delivered-to', 'x-original-to', 'envelope-to'] as const;

/**
 * The addresses in an address header, a group's members included.
 *
 * @param header - The parsed header, or several of them.
 * @returns Its addresses.
 */
function addressesOf(header: AddressObject | AddressObject[] | undefined): string[] {
  /**
   * The addresses in a list of entries, a group's members included.
   *
   * @param entries - The entries.
   * @returns Their addresses.
   */
  const list = (entries: readonly EmailAddress[]): string[] =>
    entries.flatMap((entry) => [
      ...(entry.address ? [entry.address] : []),
      ...list(entry.group ?? []),
    ]);
  if (!header) {
    return [];
  }
  return (Array.isArray(header) ? header : [header]).flatMap(({ value }) => list(value));
}

/**
 * An address as a delivery header gives it, without its angle brackets.
 *
 * @param value - The header's value.
 * @returns The address.
 */
function bareAddress(value: string): string {
  return value.replace(/^<|>$/g, '').trim();
}

/**
 * Reads a mail.
 *
 * @param source - The mail as the mailbox gave it, at most `MAIL_MAX_BYTES`.
 * @returns What was read from it.
 * @throws {Error} When it can't be parsed at all.
 */
export default async function readMail(source: Buffer): Promise<ReadMail> {
  const parsed = await simpleParser(source, PARSER_OPTIONS);
  const headers = new Map<string, string[]>();
  for (const { key, line } of parsed.headerLines) {
    if (RAW_HEADERS.has(key)) {
      const value = line
        .slice(line.indexOf(':') + 1)
        .replace(/\r?\n[ \t]+/g, ' ')
        .trim();
      headers.set(key, [...(headers.get(key) ?? []), value]);
    }
  }
  const from = addressesOf(parsed.from);
  // The parser reads the first `From` line only, while a mail host may judge another one.
  const fromLines = parsed.headerLines.filter(({ key }) => key === 'from').length;
  // One pass over the HTML for every part: a mail of many parts and much HTML costs its length.
  const images =
    typeof parsed.html === 'string'
      ? mailHtmlImages(
          parsed.html.toLowerCase(),
          parsed.attachments.flatMap((part) =>
            part.related && part.cid ? [part.cid.toLowerCase()] : [],
          ),
        )
      : null;
  const files = parsed.attachments.filter((part) => isReplyFile(part, images));
  const answered =
    parsed.inReplyTo?.split(/\s+/).find((id) => id !== '') ??
    [parsed.references ?? []].flat().at(-1);
  return {
    messageId: parsed.messageId ?? null,
    answers: answered ? [answered] : [],
    from: fromLines === 1 && from.length === 1 ? (from[0] ?? null) : null,
    subject: parsed.subject ?? null,
    recipients: [
      ...addressesOf(parsed.to),
      ...addressesOf(parsed.cc),
      ...DELIVERY_HEADERS.flatMap((name) => (headers.get(name) ?? []).map(bareAddress)),
    ],
    headers,
    text: (parsed.text ?? '').replace(/\r\n?/g, '\n'),
    files: files.slice(0, MAX_MAIL_FILES).map((part) => ({
      name: mailFileName(part.filename ?? ''),
      cid: part.cid ?? null,
      content: part.content,
    })),
    moreFiles: Math.max(0, files.length - MAX_MAIL_FILES),
  };
}
