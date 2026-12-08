import { Hono } from 'hono';
import { DatabaseAdapter } from '../db/adapter';
import { AppEnv } from '../types';
import { generateRandomHex } from '../utils/crypto';

let imagesTableReady = false;

async function ensureImagesTable(db: DatabaseAdapter) {
  if (imagesTableReady) return;
  await db.execute(`
    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )
  `);
  imagesTableReady = true;
}

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);

// Decode base64 to Uint8Array (works in both Node and Cloudflare Workers)
function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Public router for serving images (so <img> tags in editor & shared notes work directly)
export const publicImagesRouter = new Hono<AppEnv>();

publicImagesRouter.get('/:id', async (c) => {
  const db = c.get('db');
  const imageStorage = c.get('imageStorage');
  const id = c.req.param('id').replace(/\.[a-zA-Z0-9]+$/, '');

  if (!/^[a-f0-9]+$/i.test(id)) {
    return c.text('Invalid image id', 400);
  }

  try {
    // 1. Check local filesystem storage first (Docker / Node intranet mode)
    if (imageStorage) {
      const localImg = await imageStorage.read(id);
      if (localImg) {
        return new Response(localImg.bytes as unknown as BodyInit, {
          status: 200,
          headers: {
            'Content-Type': localImg.mimeType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    // 2. Fall back to database storage (Cloudflare D1 or legacy SQLite rows)
    await ensureImagesTable(db);
    const row = await db.get<{ mime_type: string; data: string }>(
      'SELECT mime_type, data FROM images WHERE id = ?',
      [id]
    );

    if (!row) {
      return c.text('Image not found', 404);
    }

    const bytes = base64ToBytes(row.data);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': row.mime_type,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('Failed to serve image:', err);
    return c.text('Failed to load image', 500);
  }
});

// Protected router for uploading images
export const protectedImagesRouter = new Hono<AppEnv>();

protectedImagesRouter.post('/', async (c) => {
  const db = c.get('db');
  const imageStorage = c.get('imageStorage');

  const body = await c.req.json<{ data?: string; mimeType?: string }>();
  const rawData = body.data || '';
  let mimeType = (body.mimeType || '').toLowerCase().trim();
  let base64 = rawData;

  // Support data URLs like "data:image/webp;base64,..."
  const dataUrlMatch = rawData.match(/^data:([^;]+);base64,(.+)$/);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase();
    base64 = dataUrlMatch[2];
  }

  if (!base64 || !ALLOWED_MIME_TYPES.has(mimeType)) {
    return c.json(
      { error: 'INVALID_IMAGE', message: '不支持的图片格式（支持 PNG/JPG/WebP/GIF/SVG）' },
      400
    );
  }

  const approxSize = Math.floor((base64.length * 3) / 4);
  const maxBytes = imageStorage?.maxSizeBytes ?? Math.floor(1.2 * 1024 * 1024);
  if (approxSize > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1);
    return c.json(
      { error: 'IMAGE_TOO_LARGE', message: `图片体积过大，请控制在 ${maxMb}MB 以内` },
      413
    );
  }

  const id = generateRandomHex(10);

  // Store as local file on disk when running on Node / Docker
  if (imageStorage) {
    const bytes = base64ToBytes(base64);
    await imageStorage.save(id, mimeType, bytes);
    return c.json(
      {
        id,
        url: `/api/images/${id}`,
        mimeType,
        size: bytes.byteLength,
      },
      201
    );
  }

  // Otherwise store in D1 database
  await ensureImagesTable(db);
  const now = Date.now();
  await db.execute(
    'INSERT INTO images (id, mime_type, data, size, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, mimeType, base64, approxSize, now]
  );

  return c.json(
    {
      id,
      url: `/api/images/${id}`,
      mimeType,
      size: approxSize,
    },
    201
  );
});
