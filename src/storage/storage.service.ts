import type { StorageProvider } from "./providers/storage.provider.js";

export class StorageService {
  constructor(private readonly provider: StorageProvider) {}
}
