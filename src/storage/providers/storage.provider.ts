import type {
  PresignedUrlOptions,
  UploadedFile,
  UploadFileOptions,
} from "../storage.types.js";

export interface StorageProvider {
  uploadFile(options: UploadFileOptions): Promise<UploadedFile>;

  deleteFile(bucket: string, objectKey: string): Promise<void>;

  fileExists(bucket: string, objectKey: string): Promise<boolean>;

  getPresignedUrl(options: PresignedUrlOptions): Promise<string>;

  /** Creates the bucket if it does not already exist. */
  ensureBucketExists(bucket: string): Promise<void>;
}
