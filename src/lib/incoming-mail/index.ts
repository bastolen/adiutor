/**
 * @file Incoming mail's public API (decision 0072): the mailbox
 * emailed replies are read from, the reply addresses, and the rules for a
 * mail and its text. Pure: free of zod and server code, so client components
 * may import it.
 */
export {
  EXPIRED_REPLY_ADDRESS_DAYS,
  REPLY_ADDRESS_DAYS,
  REPLY_TOKEN_PATTERN,
  replyAddressFor,
} from './addresses';
export { holdsEmailLinks } from './email-links';
export {
  HELD_MAIL_DAYS,
  HELD_MAIL_KINDS,
  HELD_MAIL_PATH,
  HELD_MAIL_PROBLEMS,
  type HeldMailKind,
  heldMailPath,
  type HeldMailProblem,
  heldTitle,
  KEPT_HELD_MAIL_DAYS,
  subjectRequestNumber,
} from './held-mail';
export {
  FILE_LEFT_OUT_REASONS,
  type FileLeftOutReason,
  isReplyFile,
  type LeftOutFile,
  type LeftOutFiles,
  leftOutFiles,
  type LeftOutWhy,
  MAX_LEFT_OUT_NAMES,
  MAX_MAIL_FILES,
  type ReplyNoticeNews,
  mailFileName,
  type MailHtmlImages,
  mailHtmlImages,
  type MailPart,
  withoutImagePlaceholders,
} from './mail-files';
export {
  headerEndsWithin,
  isAutomaticMail,
  MAIL_HEAD_BYTES,
  MAIL_MAX_BYTES,
  type MailHeaders,
  MAILS_PER_RUN,
  MAX_MAIL_ATTEMPTS,
  replyTokenOf,
} from './mail-rules';
export { REPLY_MARKER_CLOSE, REPLY_MARKER_OPEN, replyMarkerLine } from './marker';
export {
  INCOMING_MAIL_OUTCOMES,
  type IncomingMailOutcome,
  REPLY_REFUSALS,
  type ReplyRefusal,
  refusalLinksToRequest,
} from './outcomes';
export { cutReply, literalMarkdown } from './reply-text';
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
