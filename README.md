# MinIO Upload — CSV & Excel File Upload Service

A small Node.js/TypeScript backend that accepts **CSV (`.csv`)** and **Excel
(`.xlsx`)** file uploads, parses their tabular content, and stores the
original file in [MinIO](https://min.io/) (S3-compatible object storage).

## Features

- `POST /api/files/upload` — upload a `.csv`/`.xlsx` file, get back a parsed
  preview (columns + rows) **and** the stored object's metadata.
- `GET /api/files/:objectKey/download-url` — get a time-limited presigned
  URL to download the original file directly from MinIO.
- `DELETE /api/files/:objectKey` — delete a stored file.
- Server-side validation of file extension/MIME type, a configurable max
  upload size, and rate limiting on the upload endpoint.
- Bucket is created automatically on startup if it doesn't exist.
- Centralized error handling with consistent JSON error responses.

## Tech stack

| Concern           | Library                                                                |
| ----------------- | ---------------------------------------------------------------------- |
| HTTP server       | [Express 5](https://expressjs.com/)                                    |
| Object storage    | [MinIO JS client](https://www.npmjs.com/package/minio)                 |
| Multipart uploads | [multer](https://www.npmjs.com/package/multer) (in-memory)             |
| CSV parsing       | [csv-parse](https://www.npmjs.com/package/csv-parse)                   |
| Excel parsing     | [exceljs](https://www.npmjs.com/package/exceljs)                       |
| Security headers  | [helmet](https://www.npmjs.com/package/helmet)                         |
| Rate limiting     | [express-rate-limit](https://www.npmjs.com/package/express-rate-limit) |
| Language          | TypeScript (ESM, `nodenext` module resolution)                         |

## Project structure

```
src/
  app.ts                        # Express app: middleware, routes, error handlers
  server.ts                     # Entry point: bootstraps storage + starts HTTP server
  config/
    env.ts                      # Loads & validates environment variables
  common/
    errors/app-error.ts         # AppError and typed HTTP error subclasses
    middleware/
      error-handler.middleware.ts
      not-found.middleware.ts
    utils/
      http-response.ts          # sendSuccess() response helper
      logger.ts                 # Minimal console logger
      sanitize-filename.ts      # Safe object-key generation (path traversal safe)
  middleware/
    multer.middleware.ts        # Multer config: memory storage, type/size validation
  modules/
    files/
      files.routes.ts           # /api/files router (wires everything together)
      files.controller.ts
      files.service.ts          # Upload orchestration: parse + store
      files.types.ts
      parse-file.ts             # Dispatches to the right parser by extension
      parsers/
        csv.parser.ts
        excel.parser.ts
  storage/
    index.ts                    # Barrel export
    storage.client.ts           # MinIO client instance
    storage.constants.ts        # Bucket name constants
    storage.service.ts          # Thin wrapper delegating to a StorageProvider
    storage.types.ts
    providers/
      storage.provider.ts       # StorageProvider interface
      minio.provider.ts         # MinIO implementation of StorageProvider
docker-compose.yml               # Local MinIO server
```

## Prerequisites

- Node.js 20+ and npm
- Docker (to run MinIO locally via `docker-compose.yml`)

## 1. Install dependencies

```bash
npm install
```

## 2. Configure environment variables

Copy the example file and adjust values as needed:

```bash
cp .env.example .env
```

| Variable                       | Description                                             | Default       |
| ------------------------------ | ------------------------------------------------------- | ------------- |
| `MINIO_ROOT_USER`              | Root username for the MinIO **server** (docker-compose) | —             |
| `MINIO_ROOT_PASSWORD`          | Root password for the MinIO **server** (docker-compose) | —             |
| `MINIO_ENDPOINT`               | Host the app connects to MinIO on                       | `localhost`   |
| `MINIO_PORT`                   | MinIO API port                                          | `9000`        |
| `MINIO_ACCESS_KEY`             | Access key the app uses to authenticate to MinIO        | —             |
| `MINIO_SECRET_KEY`             | Secret key the app uses to authenticate to MinIO        | —             |
| `MINIO_USE_SSL`                | `true`/`false` — use HTTPS to talk to MinIO             | `false`       |
| `NODE_ENV`                     | `development` / `production`                            | `development` |
| `PORT`                         | HTTP port the API listens on                            | `4000`        |
| `CORS_ORIGIN`                  | Allowed CORS origin (`*` or a specific origin)          | `*`           |
| `MAX_FILE_SIZE_MB`             | Max accepted upload size, in MB                         | `10`          |
| `MAX_PREVIEW_ROWS`             | Max rows returned in the parsed preview per request     | `5000`        |
| `PRESIGNED_URL_EXPIRY_SECONDS` | How long a generated download URL stays valid           | `900`         |
| `UPLOAD_RATE_LIMIT_WINDOW_MS`  | Rate-limit window for the upload endpoint               | `60000`       |
| `UPLOAD_RATE_LIMIT_MAX`        | Max uploads allowed per window, per client              | `20`          |

`MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` are only used by
`docker-compose.yml` to initialize the MinIO server; typically set them
equal to `MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY` for local development (this
is already the case in `.env.example`).

## 3. Start MinIO

```bash
docker compose up -d
```

This starts MinIO with:

- API on `http://localhost:9000`
- Web console on `http://localhost:9001` (login with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`)

Data persists in the `minio_data` Docker volume.

## 4. Run the app

Development (auto-reload on file changes):

```bash
npm run dev
```

Production build + run:

```bash
npm run build
npm start
```

Other scripts:

```bash
npm run typecheck   # Type-check without emitting files
```

On startup the app checks that the `documents` bucket exists in MinIO and
creates it automatically if it doesn't.

The server logs `Server listening on http://localhost:4000` once ready.

## API reference

### Health check

```
GET /health
```

```json
{ "success": true, "message": "OK" }
```

### Upload a file

```
POST /api/files/upload
Content-Type: multipart/form-data
Field name: file
```

Only `.csv` and `.xlsx` files are accepted, up to `MAX_FILE_SIZE_MB`.

```bash
curl -X POST http://localhost:4000/api/files/upload \
  -F "file=@/path/to/data.csv"
```

Response:

```json
{
  "success": true,
  "message": "File uploaded and parsed successfully",
  "data": {
    "file": {
      "bucket": "documents",
      "objectKey": "a8bb407e-...-data.csv",
      "originalName": "data.csv",
      "size": 37,
      "mimeType": "text/csv",
      "etag": "d2362b037fbf30e3ef9df4e88777226e"
    },
    "preview": {
      "columns": ["name", "age", "city"],
      "rows": [{ "name": "Alice", "age": "30", "city": "NYC" }],
      "totalRowCount": 2,
      "truncated": false
    }
  }
}
```

`preview.rows` is capped at `MAX_PREVIEW_ROWS`; `truncated` is `true` if the
file contained more rows than that.

### Get a download URL

```
GET /api/files/:objectKey/download-url
```

```bash
curl http://localhost:4000/api/files/a8bb407e-...-data.csv/download-url
```

Returns a presigned MinIO URL valid for `PRESIGNED_URL_EXPIRY_SECONDS`.

### Delete a file

```
DELETE /api/files/:objectKey
```

```bash
curl -X DELETE http://localhost:4000/api/files/a8bb407e-...-data.csv
```

### Error responses

All errors follow the same shape:

```json
{ "success": false, "message": "Only .csv and .xlsx files are supported" }
```

| Status | Meaning                                        |
| ------ | ---------------------------------------------- |
| 400    | Bad request (missing file, unparsable content) |
| 404    | File not found                                 |
| 413    | File exceeds `MAX_FILE_SIZE_MB`                |
| 415    | Unsupported file type (only `.csv`/`.xlsx`)    |
| 429    | Too many upload requests (rate limited)        |

## Security notes

- **File type validation** checks both extension and MIME type; actual
  parsing (not just headers) is what ultimately proves the file is valid
  CSV/XLSX content.
- **Safe object keys**: uploaded filenames are stripped of any path
  segments and unsafe characters before being used as a MinIO object key,
  preventing path traversal.
- **Upload size limits** and a **row-count cap** on parsed previews guard
  against memory-exhaustion/DoS from very large files.
- **Rate limiting** is applied to the upload endpoint.
- **helmet** sets standard security-related HTTP response headers.
- Only `.csv` and `.xlsx` are supported. Legacy `.xls` (binary Excel
  format) is intentionally not supported.
- Secrets (`MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, etc.) are only ever read
  from environment variables — never hard-code credentials.

## Troubleshooting

- **"Missing required environment variable"** on startup — make sure
  `.env` exists (copy from `.env.example`) and all `MINIO_*` values are set.
- **Connection refused to MinIO** — confirm `docker compose ps` shows the
  `minio` container running and that `MINIO_ENDPOINT`/`MINIO_PORT` match.
- **415 Unsupported file type** — only `.csv` and `.xlsx` files are
  accepted; rename/convert the file if needed.
