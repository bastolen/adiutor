/**
 * @file Attached files (decisions 0044, 0057, 0058). This is the module's
 * public API: whether people can attach files now, storing and discarding
 * uploads, claiming them for the text they're sent with, a video's frame,
 * finding a sent file and serving it, deleting a removed file's bytes, and
 * noting the files of a request or task that's deleted for good.
 * Nothing here decides who may write a text or read one: each text's own
 * service does, and `src/server/attachment-access.ts` asks them for the
 * upload route and the download routes. So this module never imports the
 * requests or the tasks, which both use it. The code lives in the files
 * next to it, and nothing outside this folder imports them directly.
 */
export {
  type AttachmentPlace,
  claimAttachments,
  ownUnsentUploads,
  SENT_ATTACHMENT,
  UNSENT_ATTACHMENT,
} from './claims';
export { default as noteDeletedFiles } from './deleted-files';
export { setVideoFrame } from './frames';
export {
  type AttachmentToServe,
  deleteRemovedFile,
  fileToServe,
  type SentAttachment,
  sentAttachment,
} from './serve';
export {
  type AttachmentsOn,
  attachmentsOn,
  DAILY_UPLOAD_BYTES,
  discardUploads,
  storeUpload,
  type UploadedAttachment,
} from './upload';
