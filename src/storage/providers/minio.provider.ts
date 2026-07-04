import { NotFoundError } from "../../common/errors/app-error.js";
import { env } from "../../config/env.js";
import { minioClient } from "../storage.client.js";
import type {
  PresignedUrlOptions,
  UploadFileOptions,
  UploadedFile,
} from "../storage.types.js";

import type { StorageProvider } from "./storage.provider.js";

export class MinioProvider implements StorageProvider {
  async ensureBucketExists(bucket: string): Promise<void> {
    const exists = await minioClient.bucketExists(bucket);
    if (!exists) {
      await minioClient.makeBucket(bucket);
    }
  }

  async uploadFile(options: UploadFileOptions): Promise<UploadedFile> {
    const { bucket, objectKey, buffer, mimeType, size } = options;

    const result = await minioClient.putObject(
      bucket,
      objectKey,
      buffer,
      size,
      { "Content-Type": mimeType },
    );

    return {
      bucket,
      objectKey,
      size,
      mimeType,
      etag: result.etag,
    };
  }

  async deleteFile(bucket: string, objectKey: string): Promise<void> {
    await minioClient.removeObject(bucket, objectKey);
  }

  async fileExists(bucket: string, objectKey: string): Promise<boolean> {
    try {
      await minioClient.statObject(bucket, objectKey);
      return true;
    } catch (error) {
      if (isNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }

  async getPresignedUrl(options: PresignedUrlOptions): Promise<string> {
    const { bucket, objectKey, expiry } = options;

    const exists = await this.fileExists(bucket, objectKey);
    if (!exists) {
      throw new NotFoundError(`File not found: ${objectKey}`);
    }

    return minioClient.presignedGetObject(
      bucket,
      objectKey,
      expiry ?? env.upload.presignedUrlExpirySeconds,
    );
  }
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "NotFound"
  );
}
