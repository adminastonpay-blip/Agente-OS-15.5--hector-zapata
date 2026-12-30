/**
 * Cloudflare Access JWT ingress verification for the isolated Lambda signer.
 * Uses the Access assertion added by the Cloudflare Access reverse proxy.
 * JWKS failures, stale keys, unknown kids, and invalid claims fail closed.
 */
export interface CloudflareAccessJwtConfig {
  issuer: string;
  audience: string;
  allowedSubjects: readonly string[];
  fetchImpl?: typeof fetch;
  now?: () => number;
  cacheTtlMs?: number;
}
export interface CloudflareAccessVerifier {
  verify(request: Request): Promise<boolean>;
}
type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type JwtHeader = { alg?: unknown; kid?: unknown; typ?: unknown };
type JwtClaims = {
  iss?: unknown; aud?: unknown; sub?: unknown;
  exp?: unknown; nbf?: unknown; iat?: unknown;
};
const encoder = new TextEncoder();
const MAX_TOKEN_BYTES = 16_384;
const MAX_CACHE_TTL_MS = 300_000;
function decodeSegment(segment: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) throw new TypeError("access_jwt_segment_invalid");
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - segment.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
function decodeJson<T>(segment: string): T {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeSegment(segment))) as T;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function audienceMatches(value: unknown, expected: string): boolean {
  return value === expected || (Array.isArray(value) && value.length > 0 && value.every(v => typeof v === "string") && value.includes(expected));
}
function cacheMaxAge(response: Response, configured: number): number {
  const directive = response.headers.get("cache-control")?.match(/(?:^|,)\s*max-age=(\d+)/i);
  const advertised = directive ? Number(directive[1]) * 1000 : configured;
  if (!Number.isFinite(advertised) || advertised <= 0) return 0;
  return Math.min(advertised, configured, MAX_CACHE_TTL_MS);
}
export function createCloudflareAccessJwtVerifier(config: CloudflareAccessJwtConfig): CloudflareAccessVerifier {
  let issuer: URL;
  try { issuer = new URL(config.issuer); } catch { throw new TypeError("access_issuer_invalid"); }
  if (issuer.protocol !== "https:" || issuer.pathname !== "/" || issuer.username || issuer.password || issuer.search || issuer.hash ||
      !config.audience.trim() || !Array.isArray(config.allowedSubjects) || config.allowedSubjects.length === 0 ||
      config.allowedSubjects.some(subject => typeof subject !== "string" || !subject.trim()))
    throw new TypeError("access_ingress_configuration_invalid");
  const allowedSubjects = new Set(config.allowedSubjects);
  const fetcher = config.fetchImpl ?? fetch;
  const now = config.now ?? Date.now;
  const configuredTtl = Math.min(config.cacheTtlMs ?? 60_000, MAX_CACHE_TTL_MS);
  if (!Number.isFinite(configuredTtl) || configuredTtl < 1) throw new TypeError("access_jwks_cache_configuration_invalid");
  let keys = new Map<string, CryptoKey>();
  let expiresAt = 0;
  let refresh: Promise<void> | undefined;
  let lastUnknownKidRefreshAt = 0;

  async function loadKeys(force: boolean): Promise<void> {
    if (!force && keys.size > 0 && now() < expiresAt) return;
    if (refresh) return refresh;
    refresh = (async () => {
      const response = await fetcher(new URL("/cdn-cgi/access/certs", issuer), {
        method: "GET", headers: { accept: "application/json" },
        signal: AbortSignal.timeout(5000), redirect: "error",
      });
      if (!response.ok) throw new Error("access_jwks_unavailable");
      const document: unknown = await response.json();
      if (!isRecord(document) || !Array.isArray(document.keys) || document.keys.length > 32) throw new Error("access_jwks_invalid");
      const next = new Map<string, CryptoKey>();
      for (const candidate of document.keys) {
        if (!isRecord(candidate) || candidate.kty !== "RSA" || candidate.alg !== "RS256" ||
            candidate.use !== "sig" || typeof candidate.kid !== "string" || !candidate.kid ||
            typeof candidate.n !== "string" || typeof candidate.e !== "string") continue;
        const key = await crypto.subtle.importKey(
          "jwk", candidate as JsonWebKey, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
        );
        if (next.has(candidate.kid)) throw new Error("access_jwks_duplicate_kid");
        next.set(candidate.kid, key);
      }
      if (next.size === 0) throw new Error("access_jwks_no_usable_keys");
      keys = next;
      expiresAt = now() + cacheMaxAge(response, configuredTtl);
      if (expiresAt <= now()) keys = new Map();
    })();
    try { await refresh; } finally { refresh = undefined; }
  }

  return {
    async verify(request: Request): Promise<boolean> {
      try {
        const token = request.headers.get("cf-access-jwt-assertion");
        if (!token || encoder.encode(token).length > MAX_TOKEN_BYTES) return false;
        const parts = token.split(".");
        if (parts.length !== 3) return false;
        const header = decodeJson<JwtHeader>(parts[0]);
        if (!isRecord(header) || header.alg !== "RS256" || typeof header.kid !== "string" ||
            !header.kid || (header.typ !== undefined && header.typ !== "JWT")) return false;
        const claims = decodeJson<JwtClaims>(parts[1]);
        if (!isRecord(claims) || claims.iss !== issuer.origin && claims.iss !== issuer.href.replace(/\/$/, "") ||
            !audienceMatches(claims.aud, config.audience) || typeof claims.sub !== "string" ||
            !allowedSubjects.has(claims.sub) || typeof claims.exp !== "number" || !Number.isFinite(claims.exp) ||
            (claims.nbf !== undefined && (typeof claims.nbf !== "number" || !Number.isFinite(claims.nbf))) ||
            (claims.iat !== undefined && (typeof claims.iat !== "number" || !Number.isFinite(claims.iat)))) return false;
        const seconds = Math.floor(now() / 1000);
        if (claims.exp <= seconds || (typeof claims.nbf === "number" && claims.nbf > seconds + 30) ||
            (typeof claims.iat === "number" && claims.iat > seconds + 30)) return false;
        await loadKeys(false);
        let key = keys.get(header.kid);
        if (!key) {
          const refreshNow = now();
          if (refreshNow - lastUnknownKidRefreshAt < 5000) return false;
          lastUnknownKidRefreshAt = refreshNow;
          await loadKeys(true);
          key = keys.get(header.kid);
        }
        if (!key) return false;
        const signingInput = encoder.encode(parts[0] + "." + parts[1]);
        return await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5", key, decodeSegment(parts[2]), signingInput,
        );
      } catch {
        return false;
      }
    },
  };
}

/** Rejects requests before HMAC nonce consumption or any KMS operation. */
export function guardWithCloudflareAccess(
  handler: (request: Request) => Promise<Response>,
  verifier: CloudflareAccessVerifier,
): (request: Request) => Promise<Response> {
  return async request => {
    if (!await verifier.verify(request))
      return new Response(JSON.stringify({ error: "access_ingress_rejected" }), {
        status: 401,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    return handler(request);
  };
}
