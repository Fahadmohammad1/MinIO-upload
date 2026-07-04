import { createApp } from "./app.js";
import { logger } from "./common/utils/logger.js";
import { env } from "./config/env.js";
import {
  MinioProvider,
  STORAGE_BUCKETS,
  StorageService,
} from "./storage/index.js";

async function bootstrap(): Promise<void> {
  const storageService = new StorageService(new MinioProvider());
  await storageService.ensureBucketExists(STORAGE_BUCKETS.DOCUMENTS);

  const app = createApp();

  app.listen(env.port, () => {
    logger.info(`Server listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((error: unknown) => {
  logger.error("Failed to start server", {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
