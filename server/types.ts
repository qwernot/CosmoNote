import { DatabaseAdapter } from './db/adapter';

export interface AppBindings {
  DB?: any;
  JWT_SECRET?: string;
  MASTER_PASSWORD?: string;
  ASSETS?: { fetch: typeof fetch };
}

export interface AppVariables {
  db: DatabaseAdapter;
  jwtSecret: string;
  session?: Record<string, any>;
}

export interface AppEnv {
  Bindings: AppBindings;
  Variables: AppVariables;
}
