# Project Documentation — MinIO CSV/Excel Upload Service

This document explains, in depth, **what every part of this project does and
how it all fits together**. For install/run instructions, see
[README.md](README.md). This file is the technical deep-dive.

---

## Table of contents

1. [What this project does](#what-this-project-does)
2. [High-level architecture](#high-level-architecture)
3. [Folder-by-folder / file-by-file reference](#folder-by-folder--file-by-file-reference)
4. [Request lifecycles (step-by-step)](#request-lifecycles-step-by-step)
5. [Configuration system](#configuration-system)
6. [Error handling model](#error-handling-model)
7. [File parsing pipeline](#file-parsing-pipeline)
8. [Storage layer & the provider pattern](#storage-layer--the-provider-pattern)
9. [Security model — what's protected and what isn't](#security-model--whats-protected-and-what-isnt)
10. [How to extend the project](#how-to-extend-the-project)

---

## What this project does

A Node.js/TypeScript HTTP API that:

1. Accepts a `.csv` or `.xlsx` file upload (`multipart/form-data`).
2. Validates it (extension, MIME type, size).
3. **Parses** its tabular content into JSON (columns + rows) — entirely
   in memory, without ever writing the file to local disk.
4. **Uploads** the original file bytes to a MinIO bucket for durable
   storage.
5. Returns the parsed preview + storage metadata + a presigned download
   URL in one response.
6. Also exposes endpoints to regenerate a download URL or delete a
   previously uploaded file.

There is no database — MinIO (object storage) is the only persistence
layer. There is no user authentication layer.

---

## High-level architecture

```mermaid
flowchart LR
    subgraph HTTP
        A[Client] -->|multipart/form-data| B(Express app.ts)
    end
    B --> C[filesRouter]
    C --> D[express-rate-limit]
    D --> E[multer: csvExcelUpload]
    E --> F[FilesController]
    F --> G[FilesService]
    G --> H[parseTabularFile]
    H --> H1[csv.parser.ts]
    H --> H2[excel.parser.ts]
    G --> I[StorageService]
    I --> J[StorageProvider interface]
    J --> K[MinioProvider]
    K --> L[(MinIO object storage)]
```

The codebase follows a simple **layered / ports-and-adapters** style:

| Layer             | Location                                | Responsibility                                                        |
| ----------------- | --------------------------------------- | --------------------------------------------------------------------- |
| Entry point       | `server.ts`                             | Bootstraps storage, starts the HTTP server                            |
| App wiring        | `app.ts`                                | Express instance: global middleware, route mounting, error handling   |
| Router            | `modules/files/files.routes.ts`         | Declares HTTP routes, attaches middleware, composes dependencies      |
| Controller        | `modules/files/files.controller.ts`     | HTTP-in/HTTP-out translation only                                     |
| Service           | `modules/files/files.service.ts`        | Business logic: validate → parse → upload → assemble result           |
| Parsers           | `modules/files/parsers/*`               | Turn a raw file buffer into `{ columns, rows }`                       |
| Storage (port)    | `storage/providers/storage.provider.ts` | Interface any storage backend must implement                          |
| Storage (adapter) | `storage/providers/minio.provider.ts`   | Concrete MinIO implementation of that interface                       |
| Cross-cutting     | `common/*`                              | Errors, logging, response helpers, sanitization, error/404 middleware |
| Config            | `config/env.ts`                         | Single source of truth for environment variables                      |

Each layer only depends on the layer(s) directly below it, and the
storage layer is accessed only through an **interface**
(`StorageProvider`), not a concrete class — this is what lets you swap
MinIO for S3/GCS later without touching business logic.

---

## Folder-by-folder / file-by-file reference

### `src/server.ts` — entry point

```
bootstrap():
  1. new StorageService(new MinioProvider())
  2. await storageService.ensureBucketExists(STORAGE_BUCKETS.DOCUMENTS)
  3. const app = createApp()
  4. app.listen(env.port)
```

If step 2 throws (MinIO unreachable, bad credentials, etc.), the error is
logged and `process.exit(1)` is called — the process refuses to serve
traffic against a storage backend it can't confirm is ready.

### `src/app.ts` — Express app factory

Builds and returns a configured `Express` instance (kept separate from
`server.ts` so the app can be imported/tested without actually binding a
port):

- `helmet()` — sets hardened HTTP response headers (X-Content-Type-Options,
  disables `X-Powered-By`, etc.).
- `cors({ origin: env.cors.origin })` — configurable CORS origin.
- `express.json()` / `express.urlencoded()` — 1MB body limit each (the
  upload route itself uses multipart, handled separately by multer; these
  parsers cover any future JSON/form endpoints).
- `GET /health` — trivial liveness check, returns `{ success: true, message: "OK" }`.
- `/api/files` → `filesRouter`.
- `notFoundHandler` — catches anything not matched above.
- `errorHandler` — catches everything thrown/rejected anywhere above it.

Middleware order matters here: `notFoundHandler` and `errorHandler` must
be registered **last**.

### `src/config/env.ts` — environment configuration

Single place that reads `process.env`. Exposes a frozen `env` object with
nested groups (`env.minio.*`, `env.upload.*`, `env.rateLimit.*`,
`env.cors.*`). Two helpers:

- `required(name)` — throws `Missing required environment variable: X`
  immediately at import time if unset. Used for MinIO connection details
  (`MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`) since the app
  is useless without them.
- `toNumber(name, fallback)` — parses optional numeric env vars, throwing
  only if the value is present but not a valid number.

Also exports `isProduction` (`env.nodeEnv === "production"`), used by the
error handler to decide whether to leak raw error messages.

**Why this matters:** no other file in the project reads `process.env`
directly (except `env.ts` itself) — that keeps all configuration
discoverable in one file and makes missing/misconfigured env vars fail
fast at boot instead of causing confusing runtime errors mid-request.

### `src/common/` — cross-cutting concerns

- **`errors/app-error.ts`** — `AppError` base class (`message`,
  `statusCode`, `isOperational`) plus typed subclasses:
  - `BadRequestError` (400) — malformed input, unparsable file, no file provided.
  - `NotFoundError` (404) — object key doesn't exist in the bucket.
  - `UnsupportedMediaTypeError` (415) — wrong file extension/MIME type.
  - `PayloadTooLargeError` (413) — reserved for size-related errors (multer's own `MulterError` is what actually triggers 413 today, see below).
  - `TooManyRequestsError` (429) — reserved for custom rate-limit errors (currently `express-rate-limit` responds directly with its own JSON body instead of throwing this).
- **`middleware/error-handler.middleware.ts`** — the single place that
  turns any thrown error into an HTTP response (see
  [Error handling model](#error-handling-model)).
- **`middleware/not-found.middleware.ts`** — catches unmatched routes,
  returns `404` with `Route not found: <METHOD> <path>`.
- **`utils/logger.ts`** — minimal timestamped console logger
  (`logger.info/warn/error`), no external logging dependency.
- **`utils/http-response.ts`** — `sendSuccess(res, data, statusCode, message)`
  standardizes every success response to
  `{ success: true, message, data }`.
- **`utils/sanitize-filename.ts`** — `buildSafeObjectKey(originalName)`:
  strips path separators and any character outside `[a-zA-Z0-9._-]` from
  the user-supplied filename, then prefixes it with `crypto.randomUUID()`.
  This is what makes stored object keys collision-free and immune to path
  traversal (e.g. `../../etc/passwd.csv` becomes something like
  `9f2c...-etc-passwd.csv`).

### `src/middleware/multer.middleware.ts` — upload validation

Exports `csvExcelUpload`, a configured `multer` instance:

- `storage: multer.memoryStorage()` — the file is buffered fully in RAM
  (`req.file.buffer`) and **never touches disk**. This avoids leftover
  temp files and disk-based attack surface, at the cost of memory per
  concurrent upload (bounded by `MAX_FILE_SIZE_MB`).
- `limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024, files: 1 }` — one
  file per request, capped in size.
- `fileFilter` — rejects (`415 UnsupportedMediaTypeError`) any file whose
  extension isn't `.csv`/`.xlsx` **or** whose MIME type isn't in the
  allow-list (`text/csv`, `application/vnd.ms-excel`,
  `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
  `application/octet-stream`). Both checks are required because MIME
  types are client-supplied and easily spoofed — the extension check is a
  second, independent gate, and actual parsing later is the real proof
  the content is valid.

### `src/modules/files/` — the upload feature module

- **`files.routes.ts`** — the module's **composition root**. On import,
  it builds the dependency chain once:
  `new MinioProvider()` → `new StorageService(provider)` →
  `new FilesService(storageService)` → `new FilesController(filesService)`,
  then declares:
  - `POST /upload` → `uploadRateLimiter` → `csvExcelUpload.single("file")` → `filesController.upload`
  - `GET /:objectKey/download-url` → `filesController.getDownloadUrl`
  - `DELETE /:objectKey` → `filesController.remove`

  `uploadRateLimiter` (`express-rate-limit`) allows `UPLOAD_RATE_LIMIT_MAX`
  requests per `UPLOAD_RATE_LIMIT_WINDOW_MS` per client (keyed by IP by
  default), responding `429` with a fixed JSON body once exceeded.

- **`files.controller.ts`** — three thin async handlers:
  - `upload` — asserts `req.file` exists (throws `400` otherwise), calls
    `filesService.uploadAndParse(file)`, responds `201`.
  - `getDownloadUrl` — reads `req.params.objectKey`, calls
    `filesService.getDownloadUrl`, responds `200` with `{ url }`.
  - `remove` — reads `req.params.objectKey`, calls
    `filesService.deleteFile`, responds `200` with `data: null`.

  No try/catch anywhere: Express 5 automatically forwards thrown errors
  and rejected promises from these handlers to `errorHandler`.

- **`files.service.ts`** — `FilesService.uploadAndParse(file)`:
  1. Reject empty/missing files.
  2. `parseTabularFile(name, buffer, maxPreviewRows)` — parse **before**
     uploading, so invalid content never reaches storage.
  3. `buildSafeObjectKey(name)` — generate the storage key.
  4. `storageService.uploadFile(...)` — persist the original bytes to
     MinIO.
  5. `storageService.getPresignedUrl(...)` — mint an initial download URL
     to include directly in the upload response (convenience — clients
     don't have to make a second request).
  6. Return `{ file: UploadedFileInfo, preview: ParsedTablePreview }`.

  `getDownloadUrl(objectKey)` and `deleteFile(objectKey)` simply delegate
  to `storageService`, always scoped to the single `STORAGE_BUCKETS.DOCUMENTS`
  bucket constant.

- **`files.types.ts`** — shared shapes:
  - `ParsedTablePreview { columns, rows, totalRowCount, truncated }`
  - `UploadedFileInfo { bucket, objectKey, originalName, size, mimeType, etag, downloadUrl }`
  - `UploadFileResult { file, preview }`

- **`parse-file.ts`** — `parseTabularFile(originalName, buffer, maxRows)`:
  looks at the file extension and dispatches to `parseCsv` or
  `parseExcel`; throws `415 UnsupportedMediaTypeError` for anything else
  (defense in depth — multer's filter should already have blocked this).

- **`parsers/csv.parser.ts`** — uses `csv-parse/sync`'s `parse()` with
  `columns: true` (first row becomes object keys), `skip_empty_lines`,
  `trim`, `bom: true` (handles UTF-8 BOM from Excel-exported CSVs). Wraps
  parse failures in `400 BadRequestError`. Slices the result to `maxRows`
  and reports `totalRowCount`/`truncated`.

- **`parsers/excel.parser.ts`** — uses `exceljs`'s `Workbook.xlsx.load()`
  on the buffer, reads the **first worksheet only**, treats row 1 as
  headers, then iterates rows building `{ column: value }` records, again
  capped at `maxRows`. (See [Known quirks](#known-quirks) for the `as any`
  cast here.)

### `src/storage/` — object storage layer

- **`storage.client.ts`** — a single shared `minio.Client` instance,
  configured from `env.minio.*`.
- **`storage.constants.ts`** — `STORAGE_BUCKETS = { DOCUMENTS: "documents" }`
  — the one bucket this app uses today; add more keys here if you need
  additional buckets.
- **`storage.types.ts`** — `UploadFileOptions`, `UploadedFile`,
  `PresignedUrlOptions` — the vocabulary the storage layer speaks in,
  independent of any specific SDK.
- **`storage.service.ts`** — `StorageService` — a thin pass-through
  wrapper around whatever `StorageProvider` it's constructed with. Exists
  so the rest of the app depends on this class, not on a specific
  provider.
- **`providers/storage.provider.ts`** — the `StorageProvider` **interface**:
  `uploadFile`, `deleteFile`, `fileExists`, `getPresignedUrl`,
  `ensureBucketExists`. This is the "port" in ports-and-adapters — any
  backend (MinIO, S3, GCS, local disk...) just needs to implement this
  shape.
- **`providers/minio.provider.ts`** — the "adapter": implements
  `StorageProvider` using the `minio` SDK.
  - `ensureBucketExists` — `bucketExists()` then `makeBucket()` if missing.
  - `uploadFile` — `putObject(bucket, key, buffer, size, { "Content-Type": mimeType })`, returns bucket/key/size/mimeType/etag.
  - `deleteFile` — `removeObject()`.
  - `fileExists` — `statObject()`, treats a `NotFound` error code as `false`, rethrows anything else.
  - `getPresignedUrl` — checks `fileExists` first (throws `404` if not),
    then `presignedGetObject(bucket, key, expiry ?? env.upload.presignedUrlExpirySeconds)`.
- **`index.ts`** — barrel file re-exporting everything above, so
  consumers just `import { StorageService, MinioProvider, STORAGE_BUCKETS } from "../../storage/index.js"`.

---

## Request lifecycles (step-by-step)

### `POST /api/files/upload`

```mermaid
sequenceDiagram
    participant Client
    participant RateLimit as express-rate-limit
    participant Multer as csvExcelUpload
    participant Controller as FilesController
    participant Service as FilesService
    participant Parser
    participant Storage as StorageService/MinioProvider
    participant MinIO

    Client->>RateLimit: POST /api/files/upload (multipart)
    RateLimit-->>Client: 429 if over limit, else continue
    RateLimit->>Multer: forward request
    Multer->>Multer: fileFilter (extension + MIME check)
    Multer-->>Client: 415 if rejected
    Multer->>Controller: req.file populated
    Controller->>Service: uploadAndParse(file)
    Service->>Parser: parseTabularFile(name, buffer, maxRows)
    Parser-->>Service: preview (or throws 400/415)
    Service->>Service: buildSafeObjectKey(name)
    Service->>Storage: uploadFile(...)
    Storage->>MinIO: putObject(...)
    MinIO-->>Storage: etag
    Service->>Storage: getPresignedUrl(...)
    Storage->>MinIO: presignedGetObject(...)
    MinIO-->>Storage: signed URL
    Service-->>Controller: { file, preview }
    Controller-->>Client: 201 { success, message, data }
```

### `GET /api/files/:objectKey/download-url`

`Controller.getDownloadUrl` → `Service.getDownloadUrl` →
`StorageService.getPresignedUrl` → `MinioProvider.getPresignedUrl`
(`fileExists` check → `presignedGetObject`) → `200 { url }`, or `404` if
the object key doesn't exist.

### `DELETE /api/files/:objectKey`

`Controller.remove` → `Service.deleteFile` → `StorageService.deleteFile` →
`MinioProvider.deleteFile` (`removeObject`) → `200 { data: null }`.
Note: this does **not** check existence first, so deleting a non-existent
key currently still returns `200` (MinIO's `removeObject` doesn't error on
a missing key).

---

## Configuration system

All configuration flows through `config/env.ts` → `env` object. See
[README.md](README.md#2-configure-environment-variables) for the full
variable table. Key behavioral points:

- Missing `MINIO_*` connection variables crash the app **at startup**
  (fail fast), not on the first request.
- `MAX_FILE_SIZE_MB`, `MAX_PREVIEW_ROWS`, `PRESIGNED_URL_EXPIRY_SECONDS`,
  `UPLOAD_RATE_LIMIT_*` all have safe numeric defaults if unset.
- `CORS_ORIGIN` defaults to `*` (open) — tighten this for production.

---

## Error handling model

```
throw AppError subclass  ─┐
throw MulterError         ├─▶ errorHandler (app.ts, mounted last)
throw/reject anything else┘        │
                                    ├─ AppError        → status = err.statusCode
                                    ├─ MulterError      → 413 if LIMIT_FILE_SIZE, else 400
                                    └─ unknown Error    → logged, 500
                                                          (message hidden in production)
```

Because Express 5 auto-forwards rejected promises from `async` route
handlers, none of the controllers/services need manual `try/catch` — they
just `throw`. This keeps business logic code focused on the happy path
and error _conditions_, not error _plumbing_.

Every response — success or error — has the same envelope shape:

```json
// success
{ "success": true, "message": "...", "data": { ... } }
// error
{ "success": false, "message": "..." }
```

---

## File parsing pipeline

```
buffer + originalName + maxRows
        │
        ▼
  parseTabularFile()  ── extension? ──▶ ".csv"  → parseCsv()
        │                              ".xlsx" → parseExcel()
        │                              other    → 415
        ▼
  ParsedTablePreview { columns, rows, totalRowCount, truncated }
```

Both parsers share the same contract and the same defensive design:

- Parsing happens **before** anything is written to MinIO — a file that
  fails to parse never gets uploaded.
- `rows` is truncated to `maxRows` (`MAX_PREVIEW_ROWS`) to bound response
  size/memory regardless of how large the source file is; `totalRowCount`
  and `truncated` tell the caller the real size.
- Parse failures are converted to `400 BadRequestError` with the
  underlying library's message included, rather than surfacing as an
  unhandled `500`.

Only the **first worksheet** of an `.xlsx` workbook is read. Legacy binary
`.xls` files are intentionally unsupported (`exceljs` can't read that
format).

---

## Storage layer & the provider pattern

The app never calls the `minio` SDK directly outside of
`storage/providers/minio.provider.ts` and `storage/storage.client.ts`.
Everything else — the `files` module included — only knows about the
`StorageProvider` interface via `StorageService`. That means:

- To add S3 support, you'd write `storage/providers/s3.provider.ts`
  implementing the same five methods, and swap
  `new MinioProvider()` → `new S3Provider()` in `files.routes.ts` (and
  `server.ts`). No other file changes.
- Bucket creation (`ensureBucketExists`) happens once at server startup,
  not per-request, to avoid an extra round trip on every upload.

---

## Security model — what's protected and what isn't

**Protected:**

- File type is validated by extension + MIME type, and again implicitly
  by successful parsing.
- Upload size is capped (`MAX_FILE_SIZE_MB`); multer also caps `files: 1`.
- Uploaded filenames are sanitized into random, path-traversal-safe object
  keys (`buildSafeObjectKey`) — the original filename is preserved only as
  metadata (`originalName` in the response), never used as-is for storage.
- The upload endpoint is rate-limited.
- `helmet()` sets standard hardened response headers.
- Download links are **presigned and time-limited**
  (`PRESIGNED_URL_EXPIRY_SECONDS`, default 15 minutes) rather than
  permanent public URLs.
- Unhandled error messages/stack traces are hidden from clients when
  `NODE_ENV=production` (only logged server-side).

**Not currently protected (good next steps if this goes to production):**

- **No authentication/authorization** on any endpoint — anyone who can
  reach the API can upload, request a download URL for, or delete any
  file if they know its `objectKey`. Object keys are random UUIDs, so
  they aren't guessable, but they _do_ leak to whoever receives the
  upload response.
- `DELETE` doesn't verify the caller "owns" the file — there's no
  ownership concept at all yet.
- `CORS_ORIGIN` defaults to `*`; lock this down per-environment.
- Rate limiting is per-process, in-memory — it resets on restart and
  doesn't share state across multiple server instances/replicas. For
  multi-instance deployments, back it with Redis (e.g.
  `rate-limit-redis`).

---

## Known quirks

- `exceljs`'s bundled type declarations (`node_modules/exceljs/index.d.ts`)
  declare a stale global `interface Buffer extends ArrayBuffer {}` that
  conflicts with modern generic `Buffer<T>` types from newer `@types/node`.
  This causes a false compile error on `workbook.xlsx.load(buffer)`.
  Worked around with a narrow `buffer as any` cast at that single call
  site in `excel.parser.ts` (see the comment there) — this is a type-only
  workaround, not a runtime behavior change.
- `exceljs` depends on an old `uuid@8.3.2` flagged by `npm audit`
  (GHSA-w5hq-g745-h8pq). Fixed via `"overrides": { "uuid": "^11.1.1" }` in
  `package.json` instead of downgrading `exceljs` to its ancient
  "fixed" `3.4.0` release. Verified `exceljs` still reads/writes `.xlsx`
  correctly with the overridden `uuid`.

---

## How to extend the project

- **Add a new file type** (e.g. `.xls`, `.json`): add a new parser in
  `modules/files/parsers/`, add its extension to
  `ALLOWED_EXTENSIONS`/`ALLOWED_MIME_TYPES` in `multer.middleware.ts`, and
  add a `case` in `parse-file.ts`.
- **Add authentication:** add an auth middleware in `common/middleware/`
  and apply it in `files.routes.ts` before the controller handlers; you
  could also record an "owner" on upload (would require a database, which
  this project doesn't have yet).
- **Add a database** (e.g. to track upload history): add a new module
  (e.g. `modules/uploads-log/`) following the same
  routes → controller → service pattern, called from
  `FilesService.uploadAndParse` after a successful upload.
- **Swap storage backend:** implement `StorageProvider` in a new
  `storage/providers/*.provider.ts` file and swap the instantiation in
  `files.routes.ts`/`server.ts`.
