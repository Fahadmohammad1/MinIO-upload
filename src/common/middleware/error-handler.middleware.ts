import type { NextFunction, Request, Response } from "express";
import { MulterError } from "multer";
import { isProduction } from "../../config/env.js";
import { AppError } from "../errors/app-error.js";
import { logger } from "../utils/logger.js";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    if (!err.isOperational) {
      logger.error(err.message, { stack: err.stack });
    }
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  if (err instanceof MulterError) {
    const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res.status(statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  const error = err instanceof Error ? err : new Error("Unknown error");
  logger.error("Unhandled error", {
    message: error.message,
    stack: error.stack,
  });

  res.status(500).json({
    success: false,
    message: isProduction ? "Internal server error" : error.message,
  });
}
