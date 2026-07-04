import type { Request, Response } from "express";
import { BadRequestError } from "../../common/errors/app-error.js";
import { sendSuccess } from "../../common/utils/http-response.js";
import type { FilesService } from "./files.service.js";

export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  upload = async (req: Request, res: Response): Promise<void> => {
    const file = req.file;
    if (!file) {
      throw new BadRequestError(
        'No file provided. Attach it under the "file" field',
      );
    }

    const result = await this.filesService.uploadAndParse(file);
    sendSuccess(res, result, 201, "File uploaded and parsed successfully");
  };

  getDownloadUrl = async (req: Request, res: Response): Promise<void> => {
    const objectKey = req.params.objectKey as string;
    const url = await this.filesService.getDownloadUrl(objectKey);
    sendSuccess(res, { url }, 200, "Download URL generated");
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const objectKey = req.params.objectKey as string;
    await this.filesService.deleteFile(objectKey);
    sendSuccess(res, null, 200, "File deleted successfully");
  };
}
