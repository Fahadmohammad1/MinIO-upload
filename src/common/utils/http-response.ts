import type { Response } from "express";

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  message = "Success",
): Response {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}
