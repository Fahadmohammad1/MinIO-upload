import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env.js";
import { csvExcelUpload } from "../../middleware/multer.middleware.js";
import { MinioProvider, StorageService } from "../../storage/index.js";
import { FilesController } from "./files.controller.js";
import { FilesService } from "./files.service.js";

const storageService = new StorageService(new MinioProvider());
const filesService = new FilesService(storageService);
const filesController = new FilesController(filesService);

const uploadRateLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  limit: env.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many uploads, please try again later",
  },
});

export const filesRouter: Router = Router();

filesRouter.post(
  "/upload",
  uploadRateLimiter,
  csvExcelUpload.single("file"),
  filesController.upload,
);

filesRouter.get("/:objectKey/download-url", filesController.getDownloadUrl);
filesRouter.delete("/:objectKey", filesController.remove);
