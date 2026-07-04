import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function toNumber(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined || value.trim().length === 0) return fallback;
  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new Error(
      `Environment variable ${name} must be a number, got: ${value}`,
    );
  }
  return parsed;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: toNumber("PORT", 4000),

  cors: {
    origin: process.env.CORS_ORIGIN ?? "*",
  },

  minio: {
    endPoint: required("MINIO_ENDPOINT"),
    port: toNumber("MINIO_PORT", 9000),
    useSSL: process.env.MINIO_USE_SSL === "true",
    accessKey: required("MINIO_ACCESS_KEY"),
    secretKey: required("MINIO_SECRET_KEY"),
  },

  upload: {
    // Maximum accepted upload size, in megabytes.
    maxFileSizeMb: toNumber("MAX_FILE_SIZE_MB", 10),
    // Caps how many parsed rows are returned in a response to avoid
    // unbounded memory/response size from very large spreadsheets.
    maxPreviewRows: toNumber("MAX_PREVIEW_ROWS", 5000),
    // How long (in seconds) a generated download URL stays valid.
    presignedUrlExpirySeconds: toNumber("PRESIGNED_URL_EXPIRY_SECONDS", 900),
  },

  rateLimit: {
    windowMs: toNumber("UPLOAD_RATE_LIMIT_WINDOW_MS", 60_000),
    max: toNumber("UPLOAD_RATE_LIMIT_MAX", 20),
  },
} as const;

export const isProduction = env.nodeEnv === "production";
