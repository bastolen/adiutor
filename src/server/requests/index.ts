/**
 * @file Requests: what companies raise with the staff and work through with
 * them. Listing them, showing them as a board, reading one with its conversation, raising one,
 * replying to it, changing its status, correcting its details, editing its
 * texts, assigning it to staff members, subscribing to it, what an email
 * about it may tell someone on it, how each reader reads its activity, and
 * whether someone gets the Requests section of the navigation.
 *
 * Who sees what: the staff see every company's requests, a company's members
 * their own company's while it's active, and a request someone may not see
 * is reported as not found. Only the staff see a request's priority. People
 * appear by name and side, never by email address: a company's Clients and
 * Watchers can't see its member list.
 *
 * This is the module's public API: the code lives in the files next to it,
 * and nothing outside this folder imports them directly. The values and
 * rules of requests are in `src/lib/requests`.
 */
export type { RequestPerson } from './access';
export { setActivityView } from './activity-view';
export {
  countOpenRequests,
  countOverdueRequests,
  getRequestSettings,
  listRequestCompanies,
  listRequests,
} from './list';
export { default as showsRequests } from './navigation';
export { listBoard } from './board';
export type { BoardCard, BoardLane, ListBoardOptions } from './board';
export type { ListRequestsOptions, RequestCompany, RequestListItem, SearchFound } from './list';
export { findRequest, findRequestAddress, getRequest } from './detail';
export type { RatingView, RequestDetail } from './detail';
export type { RequestDeadlines, RequestDeadlineView } from './deadline-view';
export type { RequestFileView } from './detail-files';
export type { SignedInAsMark } from './detail-reader';
export type {
  MentionedPerson,
  RequestAttachmentView,
  RequestText,
  TextVersion,
} from './detail-texts';
export { MAX_EARLIER_CHUNKS } from './detail-thread';
export type { EntryFieldView, EntryTimeView, RequestEntryView } from './detail-thread';
export type {
  CompanyTimeEntryView,
  CompanyTimeView,
  RequestTimeView,
  TimeEntryView,
  TimeVersionView,
} from './detail-time';
export {
  changeTime,
  type ChangeTimeInput,
  type LogTimeInput,
  logTime,
  removeTime,
  type RemoveTimeInput,
} from './time';
export { editReply, editRequestDescription } from './edits';
export { default as addNote } from './notes';
export { default as raiseRequest } from './raise';
export { emailRequestType, setEmailRequestType } from './email-type';
export { listRaisableFor } from './raise-for';
export type { RaisableForPerson } from './raise-for';
export { default as replyToRequest, type ReplyableRequest, replyableRequest } from './reply';
export { default as changeRequestStatus } from './status';
export { default as answerSolution } from './solutions';
export { answerByLink, createAnswerLink, readAnswerLink } from './answer-links';
export {
  createReplyAddress,
  findReplyAddress,
  type FoundReplyAddress,
  noteReplyAddressUsed,
} from './reply-addresses';
export type { AnswerLinkView } from './answer-links';
export { default as updateRequestDetails } from './details';
export {
  changeAssignees,
  countAssignedRequests,
  listAssignableStaff,
  unassignFrom,
} from './assignees';
export type { AssignableStaffMember } from './assignees';
export { listMentionable } from './mentions';
export {
  changeSubscribers,
  listSubscribable,
  subscribe,
  unsubscribe,
  unsubscribeFrom,
} from './subscribers';
export type { SubscribablePerson } from './subscribers';
export {
  type QueuedWebhookNews,
  readWebhookNews,
  type WebhookField,
  type WebhookFieldChoice,
  type WebhookFieldNow,
  type WebhookFieldValue,
  type WebhookNews,
  type WebhookNewsEvent,
  type WebhookPerson,
} from './read-webhook-news';
export { readRequestUpdate } from './read-request-update';
export type { QueuedRequestNews, RequestUpdate, RequestUpdateItem } from './request-update';
export type { MentionablePerson } from './mentions';
export {
  addRequestType,
  archiveRequestType,
  areRequestTypesAsBuiltIn,
  listRequestTypes,
  moveRequestType,
  nameBuiltInRequestTypes,
  restoreRequestType,
  updateRequestType,
} from './types';
export type { RequestTypeView } from './types';
export {
  default as changeRequestFields,
  type FieldChoiceView,
  type FieldValueChange,
  listRaiseFields,
  type RaiseFieldView,
  type RequestFieldValueView,
} from './request-fields';
export { default as changeRequestTags } from './request-tags';
export { default as deleteRequest, eraseNextRequestsOf } from './delete';
export { default as deleteRequestTextVersion } from './delete-version';
export { default as listRequestNumbers } from './request-numbers';
export { linkRequests, unlinkRequests } from './links';
export { default as mergeRequest } from './merge';
export {
  assertMayLinkRequests,
  type LinkableRequest,
  lockRequestToLink,
  mayLinkRequests,
  readableRequest,
  readableRequests,
  requestAsNewText,
  type RequestSeenElsewhere,
  type RequestsSeenElsewhere,
  requestPageToLink,
  requestToLink,
} from './outside-links';
export { default as rateRequest } from './ratings';
export { getRatingsEnabled, readRatingsEnabled, setRatingsEnabled } from './ratings-setting';
export type { LinkedRequestView, MergedIntoView } from './links';
export { addTag, archiveTag, listTags, restoreTag, updateTag } from './tags';
export type { TagLabel, TagView } from './tags';
export {
  addRequestField,
  archiveRequestField,
  listRequestFields,
  moveRequestField,
  restoreRequestField,
  updateRequestField,
} from './fields';
export type { FieldOptionInput, FieldOptionView, RequestFieldView } from './fields';
export {
  addSavedReply,
  listOwnSavedReplies,
  listSavedRepliesFor,
  listSharedSavedReplies,
  removeSavedReply,
  updateSavedReply,
} from './saved-replies';
export type { SavedReplyChoice, SavedReplyChoices, SavedReplyView } from './saved-replies';
export { mayAttachToRequests, mayReadRequestFile, removeAttachment } from './attachments';
export { STAFF_REPLY, default as syncDeadlines } from './deadlines';
export { default as noteMissedDeadlines } from './missed-deadlines';
