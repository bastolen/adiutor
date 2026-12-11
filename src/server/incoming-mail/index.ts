/**
 * @file Incoming mail's public API (decision 0072): the mailbox emailed
 * replies are read from, as the Incoming mail card of Settings saves it and
 * as the job opens and reads it, taking a mail, the notices of replies that
 * weren't added, and the staff Admins' notice of a change. Code outside this
 * folder imports only this file.
 */
export {
  type Mailbox,
  type MailSource,
  type OpenedMailbox,
  openActiveMailbox,
  type WaitingMail,
} from './mailbox';
export { type IncomingMailChange, incomingMailChangedEmailFor, mailboxName } from './notice';
export { default as readIncomingMail } from './read-incoming-mail';
export { type ReadMail, default as readMail } from './read-mail';
export {
  forgetLeftOutFiles,
  queueReplyNotice,
  type ReplyNotice,
  readReplyNotice,
} from './reply-notices';
export {
  activeReplyAddress,
  environmentMailbox,
  getIncomingMailSettings,
  type IncomingMailEnvironment,
  type IncomingMailSettings,
  openImap,
  removeIncomingMailSettings,
  saveIncomingMailSettings,
  type TryMailbox,
} from './settings';
export {
  confirmHeldMail,
  type HeldMailCompany,
  type HeldMailEmail,
  heldMailEmailFor,
  type HeldMailTarget,
  type HeldMailView,
  readHeldMail,
} from './held-mails';
export { type TakenMail, default as takeMail } from './take-mail';
