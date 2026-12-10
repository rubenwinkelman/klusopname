import { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { WorkerEnv } from './types';

const COOKIE_NAME = 'schouw_admin_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 dagen

async function sha256Buffer(input: string): Promise<ArrayBuffer> {
  const data = new TextEncoder().encode(input);
  return crypto.subtle.digest('SHA-256', data);
}

/**
 * Timing-safe vergelijking op SHA-256 digests zodat lengteverschillen geen timing-lek geven.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256Buffer(a), sha256Buffer(b)]);
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < ba.length && i < bb.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0;
}

async function getSigningKey(env: WorkerEnv): Promise<CryptoKey> {
  const secret = env.SESSION_SECRET || env.ADMIN_PIN || 'dev-only-fallback-secret';
  const keyData = await sha256Buffer(`schouw-session-key:${secret}`);
  return crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): ArrayBuffer | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

export async function createSessionToken(env: WorkerEnv): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(12)));
  const payload = `${exp}.${nonce}`;
  const key = await getSigningKey(env);
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  );
  return `${payload}.${toBase64Url(sig)}`;
}

export async function verifySessionToken(env: WorkerEnv, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [expStr, nonce, sigStr] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const sigBytes = fromBase64Url(sigStr);
  if (!sigBytes) return false;

  const payload = `${expStr}.${nonce}`;
  const key = await getSigningKey(env);
  return crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payload));
}

export async function setAdminSessionCookie(c: Context<{ Bindings: WorkerEnv }>): Promise<void> {
  const token = await createSessionToken(c.env);
  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearAdminSessionCookie(c: Context<{ Bindings: WorkerEnv }>): void {
  deleteCookie(c, COOKIE_NAME, { path: '/' });
}

export async function isAdminAuthenticated(c: Context<{ Bindings: WorkerEnv }>): Promise<boolean> {
  const token = getCookie(c, COOKIE_NAME);
  return verifySessionToken(c.env, token);
}

export async function requireAdmin(c: Context<{ Bindings: WorkerEnv }>, next: Next) {
  const ok = await isAdminAuthenticated(c);
  if (!ok) {
    return c.json({ error: 'Niet ingelogd als hovenier.' }, 401);
  }
  await next();
}

export function getConfiguredAdminPin(env: WorkerEnv): string {
  // In productie via `wrangler secret put ADMIN_PIN`. Lokaal standaard '1234' als er geen secret gezet is.
  return env.ADMIN_PIN || '1234';
}
