/**
 * @file Reads a mail from the mailbox replies by email are read from
 * (mailparser): what it answers, who sent it, where it went, the headers that
 * tell a machine sent it, and its text: the plain-text part, or its HTML as
 * text when it has none. The source is at most `MAIL_MAX_BYTES` (the mailbox
 * drivers read no more), and the parser is told to skip what isn't needed
 * (images, HTML of the text, checksums, mails attached to it). Nothing of it
 * is logged.
 */
import { type AddressObject, type EmailAddress, simpleParser } from 'mailparser';

import type { MailHeaders } from '@/lib/incoming-mail';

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
  /** The addresses it went to: `To`, `Cc`, `Delivered-To`, `X-Original-To` and `Envelope-To`. */
  recipients: string[];
  /** The headers that tell a machine sent it (`isAutomaticMail`), and those it went to. */
  headers: MailHeaders;
  /** Its text, its lines ending in `\n`; empty when it has none. */
  text: string;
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
  const answered =
    parsed.inReplyTo?.split(/\s+/).find((id) => id !== '') ??
    [parsed.references ?? []].flat().at(-1);
  return {
    messageId: parsed.messageId ?? null,
    answers: answered ? [answered] : [],
    from: fromLines === 1 && from.length === 1 ? (from[0] ?? null) : null,
    recipients: [
      ...addressesOf(parsed.to),
      ...addressesOf(parsed.cc),
      ...DELIVERY_HEADERS.flatMap((name) => (headers.get(name) ?? []).map(bareAddress)),
    ],
    headers,
    text: (parsed.text ?? '').replace(/\r\n?/g, '\n'),
  };
}
