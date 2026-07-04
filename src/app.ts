import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { errorHandler } from "./common/middleware/error-handler.middleware.js";
import { notFoundHandler } from "./common/middleware/not-found.middleware.js";
import { env } from "./config/env.js";
import { filesRouter } from "./modules/files/files.routes.js";

export function createApp(): Express {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.cors.origin }));
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.status(200).json({ success: true, message: "OK" });
  });

  app.use("/api/files", filesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
