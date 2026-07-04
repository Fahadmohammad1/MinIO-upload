import { Client } from "minio";
import { env } from "../config/env.js";

export const minioClient = new Client({
  endPoint: env.minio.endPoint,
  port: env.minio.port,
  useSSL: env.minio.useSSL,

  accessKey: env.minio.accessKey,
  secretKey: env.minio.secretKey,
});
