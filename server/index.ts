import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import path from 'path';
import fs from 'fs';
import { createCosmoApp } from './app';
import { getSqliteAdapter } from './db/sqlite';
import { ImageStorageAdapter } from './types';

const port = Number(process.env.PORT) || 3001;
const jwtSecret = process.env.JWT_SECRET || 'cosmo-super-secret-star-nexus-key';
const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'cosmo.db');
const uploadsDir = process.env.UPLOADS_DIR || path.join(path.dirname(dbPath), 'uploads');

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

const localImageStorage: ImageStorageAdapter = {
  maxSizeBytes: 15 * 1024 * 1024, // 15MB for local intranet / Docker disk storage
  async save(id: string, mimeType: string, bytes: Uint8Array) {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const ext = MIME_TO_EXT[mimeType] || 'bin';
    const filePath = path.join(uploadsDir, `${id}.${ext}`);
    await fs.promises.writeFile(filePath, bytes);
  },
  async read(id: string) {
    if (!fs.existsSync(uploadsDir)) return null;
    for (const [ext, mimeType] of Object.entries(EXT_TO_MIME)) {
      const filePath = path.join(uploadsDir, `${id}.${ext}`);
      if (fs.existsSync(filePath)) {
        const buf = await fs.promises.readFile(filePath);
        return { mimeType, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
      }
    }
    return null;
  },
};

const app = createCosmoApp({
  getDb: () => getSqliteAdapter(dbPath),
  getJwtSecret: () => jwtSecret,
  imageStorage: localImageStorage,
});

// Serve frontend assets in production
const distPath = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distPath)) {
  app.use('/*', serveStatic({ root: './dist' }));
  // SPA Fallback: for non-API routes, return index.html
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

serve({
  fetch: app.fetch,
  port,
  hostname: '0.0.0.0',
}, (info) => {
  console.log(`🌌 Cosmo Note server ignition ready on http://${info.address}:${info.port}`);
  console.log(`📁 Local data: ${dbPath} | uploads: ${uploadsDir}`);
});
