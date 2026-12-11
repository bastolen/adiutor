/**
 * @file Incoming mail's public API (decision record pending): the mailbox
 * emailed replies are read from and its rules. Pure: free of zod and server
 * code, so client components may import it.
 */
export { REPLY_ADDRESS_DAYS, REPLY_TOKEN_PATTERN, replyAddressFor } from './addresses';
export { REPLY_MARKER_CLOSE, REPLY_MARKER_OPEN, replyMarkerLine } from './marker';
export {
  DEFAULT_IMAP_PORTS,
  FOLDER_REFUSED_CODE,
  IMAP_FAILURES,
  IMAP_FIELD_MAX_LENGTH,
  IMAP_SECURITIES,
  type ImapConfig,
  type ImapFailure,
  imapFailureOf,
  type ImapProblem,
  imapProblems,
  type ImapSecurity,
  imapUrlConfig,
  type ImapView,
  imapView,
  PROCESSED_FOLDER,
} from './settings';
