import { drizzle as drizzleD1 } from 'drizzle-orm/d1';
import { drizzle as drizzleBunSqlite } from 'drizzle-orm/bun-sqlite';
import { Database } from 'bun:sqlite';
import * as schema from './schema';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface CloudflareEnv {
  DB: D1Database;
  DOCUMENTS_BUCKET?: R2Bucket;
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  ENVIRONMENT?: string;
  APP_NAME?: string;
  APP_URL?: string;
  JWT_SECRET?: string;
}

let localDbInstance: ReturnType<typeof drizzleBunSqlite<typeof schema>> | null = null;
let rawLocalSqlite: Database | null = null;

export function getLocalSqliteDatabase(): Database {
  if (!rawLocalSqlite) {
    const dbPath = process.env.DATABASE_PATH ?? (process.env.NODE_ENV === 'test' ? ':memory:' : './data/docssign.sqlite');
    if (dbPath !== ':memory:') {
      const dir = dirname(dbPath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }
    rawLocalSqlite = new Database(dbPath);
    rawLocalSqlite.run('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      rawLocalSqlite.run('PRAGMA journal_mode = WAL;');
    }
  }
  return rawLocalSqlite;
}

export function getDb(env?: { DB?: D1Database }) {
  if (env?.DB) {
    return drizzleD1(env.DB, { schema });
  }

  if (!localDbInstance) {
    const sqlite = getLocalSqliteDatabase();
    localDbInstance = drizzleBunSqlite(sqlite, { schema });
  }
  return localDbInstance;
}

export { schema };
