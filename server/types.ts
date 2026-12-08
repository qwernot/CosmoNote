import { DatabaseAdapter } from './db/adapter';

export interface AppBindings {
  DB?: any;
  JWT_SECRET?: string;
  MASTER_PASSWORD?: string;
  ASSETS?: { fetch: typeof fetch };
}

export interface ImageStorageAdapter {
  save(id: string, mimeType: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<{ mimeType: string; bytes: Uint8Array } | null>;
  maxSizeBytes?: number;
}

export interface AppVariables {
  db: DatabaseAdapter;
  jwtSecret: string;
  session?: Record<string, any>;
  imageStorage?: ImageStorageAdapter;
}

export interface AppEnv {
  Bindings: AppBindings;
  Variables: AppVariables;
}
