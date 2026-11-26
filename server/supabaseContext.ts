import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Request } from 'express';

export interface RequestSupabaseContext {
  url: string;
  anonKey: string;
  accessToken?: string;
  isAuthenticated: boolean;
  client: SupabaseClient;
}

const JWT_PATTERN = /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/;

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.startsWith('127.') ||
    lower.startsWith('10.') ||
    lower.startsWith('169.254.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true;
  }

  // Block 172.16.0.0/12
  const m172 = lower.match(/^172\.(\d+)\./);
  if (m172) {
    const secondOctet = Number(m172[1]);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }

  // Block raw IPv4 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower)) {
    return true;
  }

  return false;
}

/**
 * Validates that a forwarded Supabase Project URL is safe to connect to from the backend,
 * allowing only HTTPS Supabase endpoints (or an exact hostname match to the server's configured
 * VITE_SUPABASE_URL) and blocking loopback, private, and link-local addresses.
 */
export function validateSafeSupabaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 300 || trimmed.includes('your-project-ref')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isOfficialSupabaseHost =
    host.endsWith('.supabase.co') ||
    host.endsWith('.supabase.in') ||
    host.endsWith('.supabase.net');

  let matchesConfiguredEnvHost = false;
  const envUrl = (process.env.VITE_SUPABASE_URL ?? '').trim();
  if (envUrl) {
    try {
      matchesConfiguredEnvHost = new URL(envUrl).hostname.toLowerCase() === host;
    } catch {
      matchesConfiguredEnvHost = false;
    }
  }

  if (!isOfficialSupabaseHost && !matchesConfiguredEnvHost) {
    return null;
  }

  return `${parsed.protocol}//${parsed.host}`;
}

function sanitizeHeaderToken(raw: string | undefined, maxLen = 4096): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen || /[\r\n]/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Builds a per-request Supabase client from forwarded browser headers
 * (`x-supabase-url`, `x-supabase-anon-key`, `Authorization: Bearer <jwt>`),
 * falling back to server `process.env` when headers are absent.
 * Returns null in Local Walkthrough Mode when neither headers nor env vars are configured.
 */
export function extractSupabaseContext(req?: Request): RequestSupabaseContext | null {
  const headerUrl = sanitizeHeaderToken(req?.header('x-supabase-url'), 300);
  const headerKey = sanitizeHeaderToken(req?.header('x-supabase-anon-key'), 2048);
  const rawAuth = sanitizeHeaderToken(req?.header('authorization'), 4096);

  const envUrl = (process.env.VITE_SUPABASE_URL ?? '').trim();
  const envKey = (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

  const candidateUrl = headerUrl || envUrl;
  const candidateKey = headerKey || envKey;

  const validatedUrl = validateSafeSupabaseUrl(candidateUrl);
  if (
    !validatedUrl ||
    !candidateKey ||
    candidateKey.length < 20 ||
    candidateKey.includes('your-supabase-anon-key')
  ) {
    return null;
  }

  let accessToken: string | undefined;
  if (rawAuth.toLowerCase().startsWith('bearer ')) {
    const token = rawAuth.slice(7).trim();
    if (JWT_PATTERN.test(token)) {
      accessToken = token;
    }
  }

  const client = createClient(validatedUrl, candidateKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    ...(accessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        }
      : {}),
  });

  return {
    url: validatedUrl,
    anonKey: candidateKey,
    accessToken,
    isAuthenticated: Boolean(accessToken),
    client,
  };
}
