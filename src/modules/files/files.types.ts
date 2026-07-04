export interface ParsedTablePreview {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  totalRowCount: number;
  truncated: boolean;
}

export interface UploadedFileInfo {
  bucket: string;
  objectKey: string;
  originalName: string;
  size: number;
  mimeType: string;
  etag: string;
  downloadUrl: string;
}

export interface UploadFileResult {
  file: UploadedFileInfo;
  preview: ParsedTablePreview;
}
