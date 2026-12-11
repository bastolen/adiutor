/**
 * @file Incoming mail's public API: the mailbox emailed replies are read from,
 * as the Incoming mail card of Settings saves it, and the staff Admins' notice
 * of a change. Code outside this folder imports only this file.
 */
export { type IncomingMailChange, incomingMailChangedEmailFor, mailboxName } from './notice';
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
