import { Hono, Context } from 'hono';
import { cors } from 'hono/cors';
import { DatabaseAdapter } from './db/adapter';
import { AppEnv, ImageStorageAdapter } from './types';
import { authRouter } from './routes/auth';
import { notesRouter } from './routes/notes';
import { shareRouter, noteShareManagerRouter } from './routes/share';
import { settingsRouter } from './routes/settings';
import { publicImagesRouter, protectedImagesRouter } from './routes/images';
import { authGuard } from './middleware/guard';

export interface CosmoAppOptions {
  getDb: (c: Context<AppEnv>) => DatabaseAdapter;
  getJwtSecret: (c: Context<AppEnv>) => string;
  imageStorage?: ImageStorageAdapter;
}

export function createCosmoApp(options: CosmoAppOptions) {
  const app = new Hono<AppEnv>();

  // Inject db, secret and optional local image storage at the very beginning of request pipeline
  app.use('*', async (c, next) => {
    c.set('db', options.getDb(c));
    c.set('jwtSecret', options.getJwtSecret(c));
    if (options.imageStorage) {
      c.set('imageStorage', options.imageStorage);
    }
    await next();
  });

  // CORS
  app.use('*', cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposeHeaders: ['Content-Length'],
    maxAge: 86400,
  }));

  // Health check
  app.get('/api/health', (c) => c.json({ status: 'ok', time: Date.now() }));

  // Protect password change endpoint with authGuard
  app.use('/api/auth/change-password', authGuard);

  // Public Routes
  app.route('/api/auth', authRouter);
  app.route('/api/share', shareRouter);
  app.route('/api/images', publicImagesRouter);

  // Protected Routes (Guarded by SiYuan-style Master Access Code)
  const protectedApi = new Hono<AppEnv>();
  protectedApi.use('*', authGuard);
  protectedApi.route('/notes', notesRouter);
  protectedApi.route('/notes', noteShareManagerRouter);
  protectedApi.route('/settings', settingsRouter);
  protectedApi.route('/images', protectedImagesRouter);

  app.route('/api', protectedApi);

  return app;
}
