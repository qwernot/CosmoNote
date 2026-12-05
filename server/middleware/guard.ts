import { Context, Next } from 'hono';
import { AppEnv } from '../types';
import { verifySessionToken } from '../utils/crypto';

export async function authGuard(c: Context<AppEnv>, next: Next) {
  const jwtSecret = c.get('jwtSecret');

  // Check Authorization header or Cookie FIRST (zero DB queries on valid token!)
  const authHeader = c.req.header('Authorization');
  let token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;

  if (!token) {
    const cookie = c.req.header('Cookie');
    if (cookie) {
      const match = cookie.match(/cosmo_session=([^;]+)/);
      if (match) token = match[1];
    }
  }

  if (token) {
    const payload = await verifySessionToken(token, jwtSecret);
    if (payload && payload.authenticated) {
      c.set('session', payload);
      await next();
      return;
    }
    return c.json({ error: 'UNAUTHORIZED', message: '授权会话已失效，请重新验证' }, 401);
  }

  // Only hit DB to distinguish NOT_INITIALIZED vs UNAUTHORIZED when no token is provided
  const db = c.get('db');
  const passRow = await db.get('SELECT value FROM settings WHERE key = ?', ['master_password_hash']);
  const envPass = c.env?.MASTER_PASSWORD || (typeof process !== 'undefined' ? process.env?.MASTER_PASSWORD : undefined);

  if (!passRow && !envPass) {
    return c.json({ error: 'NOT_INITIALIZED', message: '尚未设置访问授权码，请先初始化' }, 403);
  }

  return c.json({ error: 'UNAUTHORIZED', message: '请先输入访问授权码' }, 401);
}
