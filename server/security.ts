import dns from 'node:dns/promises';
import net from 'node:net';

export const DEMO_BASE_URL = 'demo://zcode-sandbox';
export const GEMINI_MANAGED_BASE_URL = 'gemini://server-managed';

export interface UrlValidationResult {
  ok: boolean;
  isDemo?: boolean;
  isManagedGemini?: boolean;
  normalizedUrl?: string;
  error?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (cleaned.startsWith('::ffff:')) {
    const v4Part = cleaned.slice('::ffff:'.length);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIpv4(v4Part);
    }
  }

  if (net.isIPv4(cleaned)) {
    return isPrivateOrReservedIpv4(cleaned);
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    // Unique local (fc00::/7) and link-local (fe80::/10)
    const firstHextet = parseInt(cleaned.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    return false;
  }

  return true;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function validateExternalBaseUrlSync(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Base URL is required.' };
  }

  if (trimmed.toLowerCase() === DEMO_BASE_URL) {
    return { ok: true, isDemo: true, normalizedUrl: DEMO_BASE_URL };
  }

  if (trimmed.toLowerCase() === GEMINI_MANAGED_BASE_URL) {
    return { ok: true, isManagedGemini: true, normalizedUrl: GEMINI_MANAGED_BASE_URL };
  }

  // Allow users to paste bare public domains like "api.zcode.ai/v1" or "openrouter.ai/api/v1"
  // without breaking explicit non-HTTPS scheme blocking (http://, file://, javascript:, etc.)
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = !hasScheme && trimmed.includes('.') ? `https://${trimmed}` : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Invalid URL format. Example: https://api.zcode.ai/v1' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'External provider Base URL must use HTTPS (or use demo://zcode-sandbox for sandbox testing).',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in Base URL are not allowed.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, error: 'Base URL must contain a valid hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    return { ok: false, error: 'Private, loopback, and internal hostnames are blocked.' };
  }

  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    return { ok: false, error: 'Private or reserved IP addresses are not permitted.' };
  }

  const normalizedUrl = parsed.toString().replace(/\/+$/, '');
  return { ok: true, isDemo: false, normalizedUrl };
}

export async function validateAndResolveExternalUrl(rawUrl: string): Promise<UrlValidationResult> {
  const syncCheck = validateExternalBaseUrlSync(rawUrl);
  if (!syncCheck.ok || syncCheck.isDemo || syncCheck.isManagedGemini || !syncCheck.normalizedUrl) {
    return syncCheck;
  }

  const parsed = new URL(syncCheck.normalizedUrl);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(hostname)) {
    return isPrivateOrReservedIp(hostname)
      ? { ok: false, error: 'Private or reserved IP addresses are not permitted.' }
      : syncCheck;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length) {
      return { ok: false, error: `Could not resolve hostname "${hostname}".` };
    }
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        return {
          ok: false,
          error: 'Hostname resolves to a private or restricted network address.',
        };
      }
    }
    return syncCheck;
  } catch {
    return { ok: false, error: `Unable to reach host "${hostname}" (DNS lookup failed).` };
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs an outbound HTTPS fetch with SSRF-safe manual redirect handling.
 * Every redirect target is re-validated via validateAndResolveExternalUrl, and
 * sensitive auth headers are stripped if a redirect crosses origins.
 */
export async function safeFetchExternal(
  initialUrl: string,
  init: RequestInit,
  maxRedirects = 3,
): Promise<globalThis.Response> {
  let currentUrl = initialUrl;
  let currentInit: RequestInit = {
    ...init,
    headers: {
      'User-Agent': 'BdcoderAI/1.0',
      ...(init.headers as Record<string, string> | undefined),
    },
    redirect: 'manual',
  };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetch(currentUrl, currentInit);
    if (!REDIRECT_STATUSES.has(response.status)) {
      return response;
    }

    const location = response.headers.get('location');
    if (!location || hop === maxRedirects) {
      return response;
    }

    let nextUrl: URL;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      throw new Error('Provider returned an invalid redirect URL.');
    }

    const check = await validateAndResolveExternalUrl(nextUrl.toString());
    if (!check.ok || check.isDemo || !check.normalizedUrl) {
      throw new Error(check.error || 'Redirect target blocked by security policy.');
    }

    const prevOrigin = new URL(currentUrl).origin;
    const nextOrigin = nextUrl.origin;
    const nextHeaders = { ...(currentInit.headers as Record<string, string>) };

    if (prevOrigin !== nextOrigin) {
      delete nextHeaders['Authorization'];
      delete nextHeaders['authorization'];
      delete nextHeaders['x-api-key'];
      delete nextHeaders['x-goog-api-key'];
    }

    // 303 switches method to GET per RFC 9110
    if (response.status === 303 && currentInit.method !== 'GET' && currentInit.method !== 'HEAD') {
      currentInit = {
        ...currentInit,
        method: 'GET',
        body: undefined,
        headers: nextHeaders,
      };
    } else {
      currentInit = {
        ...currentInit,
        headers: nextHeaders,
      };
    }

    currentUrl = nextUrl.toString();
  }

  throw new Error('Too many redirects from provider.');
}
