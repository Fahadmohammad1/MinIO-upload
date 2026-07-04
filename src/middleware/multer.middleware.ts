import type { Request } from "express";
import multer, { type FileFilterCallback } from "multer";
import { UnsupportedMediaTypeError } from "../common/errors/app-error.js";
import { env } from "../config/env.js";

const ALLOWED_EXTENSIONS = new Set([".csv", ".xlsx"]);

const ALLOWED_MIME_TYPES = new Set([
  "text/csv",
  "application/vnd.ms-excel", // some browsers send this for .csv
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
  "application/octet-stream", // generic fallback some clients send
]);

function getExtension(filename: string): string {
  const match = /\.[^.]+$/.exec(filename);
  return match ? match[0].toLowerCase() : "";
}

function fileFilter(
  _req: Request,
  file: Express.Multer.File,
  callback: FileFilterCallback,
): void {
  const extension = getExtension(file.originalname);

  if (
    !ALLOWED_EXTENSIONS.has(extension) ||
    !ALLOWED_MIME_TYPES.has(file.mimetype)
  ) {
    callback(
      new UnsupportedMediaTypeError("Only .csv and .xlsx files are supported"),
    );
    return;
  }

  callback(null, true);
}

export const csvExcelUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.upload.maxFileSizeMb * 1024 * 1024,
    files: 1,
  },
  fileFilter,
});
