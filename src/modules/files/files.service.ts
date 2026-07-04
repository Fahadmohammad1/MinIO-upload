import { BadRequestError } from "../../common/errors/app-error.js";
import { buildSafeObjectKey } from "../../common/utils/sanitize-filename.js";
import { env } from "../../config/env.js";
import { STORAGE_BUCKETS, type StorageService } from "../../storage/index.js";
import type { UploadFileResult } from "./files.types.js";
import { parseTabularFile } from "./parse-file.js";

const BUCKET = STORAGE_BUCKETS.DOCUMENTS;

export class FilesService {
  constructor(private readonly storageService: StorageService) {}

  async uploadAndParse(file: Express.Multer.File): Promise<UploadFileResult> {
    if (!file || file.size === 0) {
      throw new BadRequestError("No file was uploaded");
    }

    const preview = await parseTabularFile(
      file.originalname,
      file.buffer,
      env.upload.maxPreviewRows,
    );

    const objectKey = buildSafeObjectKey(file.originalname);

    const uploaded = await this.storageService.uploadFile({
      bucket: BUCKET,
      objectKey,
      buffer: file.buffer,
      mimeType: file.mimetype,
      size: file.size,
    });

    const downloadUrl = await this.storageService.getPresignedUrl({
      bucket: BUCKET,
      objectKey,
    });

    return {
      file: {
        bucket: uploaded.bucket,
        objectKey: uploaded.objectKey,
        originalName: file.originalname,
        size: uploaded.size,
        mimeType: uploaded.mimeType,
        etag: uploaded.etag,
        downloadUrl,
      },
      preview,
    };
  }

  getDownloadUrl(objectKey: string): Promise<string> {
    return this.storageService.getPresignedUrl({ bucket: BUCKET, objectKey });
  }

  deleteFile(objectKey: string): Promise<void> {
    return this.storageService.deleteFile(BUCKET, objectKey);
  }
}
