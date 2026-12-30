/**
 * Cross-runtime request-bound HMAC authentication for the Worker -> Lambda signer.
 * Canonical format is newline-delimited UTF-8; do not reorder or normalize fields.
 */
export interface SignerRequestAuthConfig {
  secret: string;
  issuerId: string;
  audience: string;
  keyArn: string;
  maxClockSkewSeconds?: number;
  now?: () => number;
}
export interface SignerRequestAuthHeaders {
  "x-aston-auth-version": string;
  "x-aston-issuer": string;
  "x-aston-audience": string;
  "x-aston-key-arn": string;
  "x-aston-issued-at": string;
  "x-aston-nonce": string;
  "x-aston-body-sha256": string;
  "x-aston-signature": string;
}
const encoder = new TextEncoder();
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_256 = /^[0-9a-f]{64}$/;
function assertConfig(config: SignerRequestAuthConfig): void {
  if (typeof config.secret !== "string" || encoder.encode(config.secret).length < 32 ||
      !config.issuerId || !config.audience ||
      !/^arn:(aws|aws-us-gov|aws-cn):kms:[a-z0-9-]+:\d{12}:key\/[0-9a-f-]{36}$/i.test(config.keyArn))
    throw new TypeError("signer_request_auth_configuration_invalid");
}
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function canonical(method: string, path: string, issuer: string, audience: string,
  keyArn: string, issuedAt: string, nonce: string, bodyDigest: string): Uint8Array {
  return encoder.encode([
    "aston-signer-auth-v1", method.toUpperCase(), path, issuer, audience,
    keyArn, issuedAt, nonce, bodyDigest,
  ].join("\n"));
}
async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
function hex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function fromHex(value: string): Uint8Array {
  const result = new Uint8Array(value.length / 2);
  for (let i = 0; i < result.length; i++) result[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return result;
}
export async function createSignerRequestAuthHeaders(
  config: SignerRequestAuthConfig, method: string, path: string, body: Uint8Array,
  nonce = crypto.randomUUID(),
): Promise<SignerRequestAuthHeaders> {
  assertConfig(config);
  if (!UUID_V4.test(nonce) || !/^\/[A-Za-z0-9/_-]*$/.test(path) || !/^[A-Z]+$/.test(method.toUpperCase()))
    throw new TypeError("signer_request_auth_input_invalid");
  const issuedAt = String(Math.floor((config.now ?? Date.now)() / 1000));
  const bodyDigest = await sha256Hex(body);
  const message = canonical(method, path, config.issuerId, config.audience, config.keyArn, issuedAt, nonce, bodyDigest);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(config.secret), message));
  return {
    "x-aston-auth-version": "aston-signer-auth-v1",
    "x-aston-issuer": config.issuerId,
    "x-aston-audience": config.audience,
    "x-aston-key-arn": config.keyArn,
    "x-aston-issued-at": issuedAt,
    "x-aston-nonce": nonce,
    "x-aston-body-sha256": bodyDigest,
    "x-aston-signature": hex(signature),
  };
}
/** Verifies raw bytes and atomically consumes nonce before caller may parse or invoke KMS. */
export async function verifySignerRequestAuth(
  request: Request, rawBody: Uint8Array, config: SignerRequestAuthConfig,
  claimNonce: (nonce: string) => Promise<boolean>,
): Promise<boolean> {
  assertConfig(config);
  const h = request.headers;
  const version = h.get("x-aston-auth-version") ?? "";
  const issuer = h.get("x-aston-issuer") ?? "";
  const audience = h.get("x-aston-audience") ?? "";
  const keyArn = h.get("x-aston-key-arn") ?? "";
  const issuedAt = h.get("x-aston-issued-at") ?? "";
  const nonce = h.get("x-aston-nonce") ?? "";
  const bodyDigest = h.get("x-aston-body-sha256") ?? "";
  const signature = h.get("x-aston-signature") ?? "";
  if (version !== "aston-signer-auth-v1" || issuer !== config.issuerId ||
      audience !== config.audience || keyArn !== config.keyArn ||
      !/^\d{10}$/.test(issuedAt) || !UUID_V4.test(nonce) ||
      !HEX_256.test(bodyDigest) || !HEX_256.test(signature)) return false;
  const now = Math.floor((config.now ?? Date.now)() / 1000);
  const skew = config.maxClockSkewSeconds ?? 60;
  if (!Number.isSafeInteger(skew) || skew < 1 || skew > 300 ||
      Math.abs(now - Number(issuedAt)) > skew) return false;
  const actualDigest = await sha256Hex(rawBody);
  if (actualDigest !== bodyDigest) return false;
  const message = canonical(request.method, new URL(request.url).pathname, issuer, audience,
    keyArn, issuedAt, nonce, bodyDigest);
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(config.secret), fromHex(signature), message);
  if (!valid) return false;
  return await claimNonce(nonce);
}
