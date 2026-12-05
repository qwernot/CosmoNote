import { AuthStatus, NoteDetail, NoteMeta, SearchResult, SharedNoteContent, SharedNoteMeta } from './types';

const TOKEN_KEY = 'cosmo_token';
const LAST_ACTIVE_KEY = 'cosmo_last_active';

let lastTouchMemory = 0;

export const tokenStorage = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => {
    const now = Date.now();
    lastTouchMemory = now;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));
  },
  remove: () => {
    lastTouchMemory = 0;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LAST_ACTIVE_KEY);
  },
  // Throttled to once per 30s to avoid synchronous localStorage writes on every keydown
  touch: () => {
    const now = Date.now();
    if (now - lastTouchMemory < 30000) return;
    lastTouchMemory = now;
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));
  },
  getLastActive: () => {
    if (lastTouchMemory) return lastTouchMemory;
    const val = localStorage.getItem(LAST_ACTIVE_KEY);
    return val ? parseInt(val, 10) : 0;
  },
};

// In-memory note cache for instant note switching (Stale-While-Revalidate)
export const noteCache = new Map<string, NoteDetail>();

// Compress large raster images client-side via Canvas to stay fast and under D1 limits
async function prepareImageDataUrl(file: File): Promise<{ data: string; mimeType: string }> {
  const rawRead = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.readAsDataURL(file);
    });

  // Preserve GIF/SVG and small images (< 350KB) untouched
  if (
    file.type === 'image/gif' ||
    file.type === 'image/svg+xml' ||
    file.size <= 350 * 1024
  ) {
    const dataUrl = await rawRead();
    return { data: dataUrl, mimeType: file.type || 'image/png' };
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1920;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rawRead().then((data) => resolve({ data, mimeType: file.type || 'image/png' })).catch(reject);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const webpUrl = canvas.toDataURL('image/webp', 0.82);
      if (webpUrl.startsWith('data:image/webp')) {
        resolve({ data: webpUrl, mimeType: 'image/webp' });
      } else {
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ data: jpegUrl, mimeType: 'image/jpeg' });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      rawRead().then((data) => resolve({ data, mimeType: file.type || 'image/png' })).catch(reject);
    };
    img.src = objectUrl;
  });
}

let onUnauthorizedCallback: (() => void) | null = null;
export function setOnUnauthorized(cb: () => void) {
  onUnauthorizedCallback = cb;
}

async function request<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = tokenStorage.get();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    tokenStorage.touch();
  }

  const res = await fetch(endpoint, {
    ...options,
    headers,
  });

  if (res.status === 401 && !endpoint.startsWith('/api/auth/') && !endpoint.startsWith('/api/share/')) {
    tokenStorage.remove();
    if (onUnauthorizedCallback) onUnauthorizedCallback();
    throw new Error('UNAUTHORIZED');
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || data.error || 'Request failed');
  }

  return data as T;
}

export const api = {
  auth: {
    getStatus: () => request<AuthStatus>('/api/auth/status'),
    setup: (password: string, appTitle?: string) =>
      request<{ ok: boolean; token: string; message: string }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ password, appTitle }),
      }),
    unlock: (password: string) =>
      request<{ ok: boolean; token: string }>('/api/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean; message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },

  notes: {
    list: () => request<NoteMeta[]>('/api/notes'),
    exportAll: () => request<NoteDetail[]>('/api/notes/export'),
    get: (id: string) => request<NoteDetail>(`/api/notes/${id}`),
    create: (data: Partial<NoteDetail>) =>
      request<NoteDetail>('/api/notes', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<NoteDetail>) =>
      request<NoteDetail>(`/api/notes/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<{ ok: boolean; deleted: number }>(`/api/notes/${id}`, {
        method: 'DELETE',
      }),
    search: (query: string) => request<SearchResult[]>(`/api/notes/search?q=${encodeURIComponent(query)}`),
    batchImport: (data: {
      type: 'markdown' | 'backup';
      mode?: 'merge' | 'overwrite';
      notes: any[];
    }) =>
      request<{ ok: boolean; count: number; imported_ids: string[] }>('/api/notes/import', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  share: {
    // Owner
    updateShare: (noteId: string, data: { is_shared: boolean; password?: string; remove_password?: boolean }) =>
      request<{ ok: boolean; is_shared: boolean; share_slug: string; has_share_password: boolean }>(
        `/api/notes/${noteId}/share`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        }
      ),

    // Public Visitor
    getMeta: (slug: string) => request<SharedNoteMeta>(`/api/share/${slug}/meta`),
    view: (slug: string, password?: string) =>
      request<SharedNoteContent>(`/api/share/${slug}/view`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
  },

  settings: {
    get: () => request<Record<string, string>>('/api/settings'),
    update: (data: Record<string, string>) =>
      request<{ ok: boolean }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
  },

  images: {
    upload: async (file: File) => {
      const { data, mimeType } = await prepareImageDataUrl(file);
      return request<{ id: string; url: string; mimeType: string; size: number }>('/api/images', {
        method: 'POST',
        body: JSON.stringify({ data, mimeType }),
      });
    },
  },
};
