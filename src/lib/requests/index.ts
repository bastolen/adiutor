/**
 * @file Requests: what companies raise with the staff and work through with
 * them. This is the module's public API: the values a request can have, the
 * rules of working on one, how its activity is read, the board's lanes, its
 * number, its text, the files that may be attached to it, its tags and its
 * custom fields. The code lives in the
 * files next to it, and nothing outside this folder imports them directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it. Not to be confused
 * with `src/lib/request/`, which is about HTTP requests.
 */
export {
  ACTIVE_REQUEST_STATUSES,
  ASSIGNMENT_CHANGES,
  CLOSED_REQUEST_STATUSES,
  DEFAULT_REQUEST_STATUS_FILTER,
  ENTRY_VIA,
  INTERNAL_CHOICE,
  isAssignmentChange,
  isClosedStatus,
  isRequestPriority,
  isRequestStatus,
  isRequestStatusFilter,
  isRequestTypeKey,
  isTimeChange,
  isWrittenEntryKind,
  ONLY_STATUS_PARAM,
  REQUEST_ENTRY_KINDS,
  REQUEST_PARTICIPANT_ROLES,
  REQUEST_PRIORITIES,
  REQUEST_SIDES,
  REQUEST_STATUS_FILTERS,
  REQUEST_STATUSES,
  REQUEST_TEXT_FORMATS,
  REQUEST_TYPE_KEY_PATTERN,
  requestTypeKeyFromName,
  STAFF_ONLY_ENTRY_KINDS,
  statusesOfFilter,
  KEEP_TIME_WORKER,
  TIME_CHANGES,
  WRITTEN_ENTRY_KINDS,
  WRITTEN_TEXT_FORMAT,
} from './values';
export type {
  AssignmentChange,
  EntryVia,
  RequestEntryKind,
  RequestParticipantRole,
  RequestPriority,
  RequestSide,
  RequestStatus,
  RequestStatusFilter,
  RequestTextFormat,
  TimeChange,
  WrittenEntryKind,
} from './values';
export {
  DEFAULT_TAG_TONE,
  isTagChange,
  isTagKey,
  isTagTone,
  parseTagFilter,
  TAG_CHANGES,
  TAG_FILTER_SEPARATOR,
  TAG_KEY_PATTERN,
  TAG_TONES,
  tagFilterParam,
  tagKeyFromName,
} from './tags';
export type { TagChange, TagTone } from './tags';
export { isRatingStars, MOST_STARS, parseRatingStars, RATING_STARS } from './ratings';
export type { RatingStars } from './ratings';
export {
  canonicalFieldValue,
  FIELD_CHOICE_SEPARATOR,
  FIELD_DATE_MAX,
  FIELD_DATE_MIN,
  FIELD_FILLERS,
  FIELD_KEY_MAX_LENGTH,
  FIELD_KEY_PATTERN,
  FIELD_KINDS,
  FIELD_NUMBER_MAX_DECIMALS,
  FIELD_NUMBER_MAX_DIGITS,
  FIELD_PLACEMENTS,
  fieldKeyFromName,
  fieldNumber,
  fieldOptionKeyFromName,
  isFieldDay,
  isFieldFiller,
  isFieldKey,
  isFieldKind,
  isFieldPlacement,
  NOT_FILLED_CHOICE,
  parseCanonicalFieldValue,
} from './fields';
export type { FieldFiller, FieldKind, FieldPlacement, FieldValue } from './fields';
export {
  isLinkChange,
  isMergeSide,
  LINK_CHANGES,
  linkPair,
  MERGE_SIDES,
  mayBeMerged,
  mergeRefusal,
} from './links';
export type { LinkChange, MergeRefusal, MergeSide } from './links';
export {
  EMAIL_REPLY_KINDS,
  emailReplyAs,
  isReopening,
  mayAnswerSolution,
  mayRate,
  mayBeAssigned,
  mayChangeStatus,
  mayChangeTime,
  mayContribute,
  mayEditDescription,
  mayEditField,
  mayEditNote,
  mayEditReply,
  mayLogTime,
  mayLogTimeForOthers,
  mayProposeSolution,
  mayRemoveAttachment,
  mayReplyWithStatus,
  maySetStatus,
  mayUseSavedReplies,
  mayWaitWithReply,
  mayWriteNote,
  requestAudience,
  requestSide,
  SOLUTION_ANSWERS,
  statusAfterAnswer,
  statusAfterReply,
  statusChangeKind,
  statusChoices,
  subscriberScope,
  timeCountsByDefault,
} from './rules';
export type {
  EmailReplyKind,
  RequestAudience,
  RequestPlace,
  SolutionAnswer,
  SubscriberScope,
} from './rules';
export {
  ACTIVITY_GROUPS,
  ACTIVITY_ORDERS,
  activityKinds,
  DEFAULT_ACTIVITY_ORDER,
  DEFAULT_ACTIVITY_VIEW,
  effectiveActivityGroups,
  isActivityGroup,
  isActivityGroupShown,
  isActivityOrder,
  isIncludedActivityGroup,
  normalizeActivityGroups,
  offeredActivityGroups,
  withActivityGroup,
} from './activity';
export type { ActivityGroup, ActivityOrder, ActivityView } from './activity';
export {
  DEFAULT_REQUEST_PREFIX,
  formatRequestNumber,
  parseRequestNumber,
  parseRequestReference,
  REQUEST_PREFIX_PATTERN,
  requestNumberStartInSearch,
  requestPath,
} from './number';
export { ANSWER_LINK_PATH, answerLinkPath } from './answer-link';
export {
  DESCRIPTION_ANCHOR,
  RATING_ANCHOR,
  ENTRY_PARAM,
  RATE_PARAM,
  entryAnchor,
  entryIdOf,
  isEntryAnchor,
  isEntryId,
  requestPathAt,
  requestPathWithEntry,
} from './anchors';
export {
  BOARD_LANES,
  BOARD_PATH,
  boardColumnOf,
  boardColumns,
  CLOSED_LANE_LIMIT,
  COMPANY_BOARD_SEGMENT,
  GROUPED_LANES,
  laneAudience,
  MOVE_REFUSALS,
  moveRefusal,
  placeMovedCard,
} from './board';
export type { BoardColumn, BoardColumnKey, BoardLaneState, MoveRefusal } from './board';
export {
  autolinksAfter,
  autolinkTarget,
  cleanMultilineText,
  isStaffPage,
  lastCharacterRead,
  linkTarget,
  referencedCharacter,
  splitLinks,
  textLinkTarget,
  webAddress,
  withoutHiddenCharacters,
} from './text';
export { staffLinksAsLabels } from './staff-link-labels';
export type { TextPart } from './text';
export {
  editStoredMentions,
  isMentionKey,
  MAX_MENTIONS_PER_TEXT,
  MENTION_KEY_LENGTH,
  mentionsAsText,
  nameStoredMentions,
  storedMentionId,
  storedMentionMarker,
  storeWrittenMentions,
  writtenMentionKey,
  writtenMentionKeys,
  writtenMentionMarker,
} from './mentions';
export {
  fillPlaceholders,
  markdownLiteral,
  MAX_OWN_SAVED_REPLIES,
  MAX_SHARED_SAVED_REPLIES,
  PLACEHOLDERS,
  placeholderText,
  savedReplyExcerpt,
  unknownPlaceholders,
} from './saved-replies';
export type { Placeholder } from './saved-replies';
export { default as matchesAttachmentKind } from './attachment-checks';
export type {
  AttachmentCheck,
  AttachmentPreviewKind,
  AttachmentPreviewState,
  AttachmentType,
} from './attachments';
export {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_CONTENT_TYPES,
  ATTACHMENT_NAME_HEADER,
  ATTACHMENT_NAME_MAX_LENGTH,
  ATTACHMENT_PREVIEW_STATES,
  ATTACHMENT_TYPES,
  ATTACHMENT_UPLOAD_PATH,
  attachmentTypeOf,
  cleanAttachmentName,
  MAX_ATTACHMENTS_PER_TEXT,
  UPLOADS_AT_ONCE,
  VIDEO_FRAME_MAX_BYTES,
  VIDEO_FRAME_SIZE,
} from './attachments';
export {
  CARD_EXCERPT_LENGTH,
  excerptAround,
  foldForSearch,
  LIST_EXCERPT_LENGTH,
  MAX_SEARCH_WORDS,
  MIN_PREFIX_LENGTH,
  MIN_SEARCH_WORD_LENGTH,
  plainTextOf,
  SEARCH_TEXT_MAX_LENGTH,
  searchWords,
} from './search';
export type { ExcerptPart } from './search';
