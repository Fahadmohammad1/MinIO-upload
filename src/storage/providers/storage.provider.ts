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
}
