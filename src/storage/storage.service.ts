import type { StorageProvider } from "./providers/storage.provider.js";
import type {
  PresignedUrlOptions,
  UploadedFile,
  UploadFileOptions,
} from "./storage.types.js";

export class StorageService {
  constructor(private readonly provider: StorageProvider) {}

  ensureBucketExists(bucket: string): Promise<void> {
    return this.provider.ensureBucketExists(bucket);
  }

  uploadFile(options: UploadFileOptions): Promise<UploadedFile> {
    return this.provider.uploadFile(options);
  }

  deleteFile(bucket: string, objectKey: string): Promise<void> {
    return this.provider.deleteFile(bucket, objectKey);
  }

  fileExists(bucket: string, objectKey: string): Promise<boolean> {
    return this.provider.fileExists(bucket, objectKey);
  }

  getPresignedUrl(options: PresignedUrlOptions): Promise<string> {
    return this.provider.getPresignedUrl(options);
  }
}
