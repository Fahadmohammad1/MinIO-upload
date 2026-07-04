import { randomUUID } from "node:crypto";

/**
 * Produces a filesystem/object-storage safe key from a user supplied file
 * name. Strips any directory components and replaces characters outside a
 * conservative safe set, preventing path traversal (`../`) and other
 * injection issues when the name is later used as an object storage key.
 */
export function buildSafeObjectKey(originalName: string): string {
  const baseName = originalName.split(/[\\/]/).pop() ?? "file";
  const sanitized = baseName
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-{2,}/g, "-")
    .slice(-100);

  return `${randomUUID()}-${sanitized || "file"}`;
}
