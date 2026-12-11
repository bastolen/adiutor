/**
 * @file Where attached files are kept (decision 0044, "File storage" in the
 * guide, https://docs.adiutor.dev/self-hosting/file-storage/): a folder on the server's disk, an S3-compatible
 * bucket or a folder over SFTP, behind one interface (`FileStorage`), chosen by
 * the server's environment or on the Integrations tab of Settings. Files are
 * kept under keys made from their IDs only. This folder's public API; free of `server-only`,
 * since the jobs' command imports it too.
 */
export { activeStorage, storageFor } from './active';
export { STORAGE_FAILURES, StorageError, type StorageFailure } from './errors';
export { attachmentKey, checkKey, heldFileKey, pageKey, previewKey } from './keys';
export { openStorage, sealStorage } from './secrets';
export {
  type AttachmentEnvironment,
  type AttachmentSettings,
  attachmentLimitMb,
  getAttachmentSettings,
  saveAttachmentLimit,
  saveAttachmentsEnabled,
  saveAttachmentStorage,
  setUpStorage,
} from './settings';
export { hostKeyFingerprint } from './sftp';
export type { FileStorage, StoredFile, StoredPart } from './types';
