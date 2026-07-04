export interface UploadFileOptions {
  bucket: string;
  objectKey: string;
  buffer: Buffer;
  mimeType: string;
  size: number;
}

export interface UploadedFile {
  bucket: string;
  objectKey: string;
  size: number;
  mimeType: string;
  etag: string;
}

export interface PresignedUrlOptions {
  bucket: string;
  objectKey: string;
  expiry?: number;
}
