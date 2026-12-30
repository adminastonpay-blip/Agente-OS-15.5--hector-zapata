/**
 * Provider-neutral HTTP handler for an isolated AWS Lambda KMS signer workload.
 * Bind an AWS SDK v3 KMS client and a durable nonce store at deployment time.
 * This module never provisions keys and never exports private key material.
 */
import { verifySignerRequestAuth, type SignerRequestAuthConfig } from "./signer-request-auth.ts";
import {
  AWS_KMS_ML_DSA_65_KEY_SPEC, AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM,
  assertAwsKmsRawPayload, assertMlDsa65Signature,
  type AwsKmsMlDsa65SignerDescriptor,
} from "./ml-dsa65-signer-contract";

export interface KmsRuntimePort {
  describeKey(input: { KeyId: string }): Promise<{ KeyMetadata?: {
    Arn?: string; KeySpec?: string; KeyUsage?: string; KeyState?: string; SigningAlgorithms?: string[];
  } }>;
  getPublicKey(input: { KeyId: string }): Promise<{ KeyId?: string; KeySpec?: string; KeyUsage?: string; SigningAlgorithms?: string[]; PublicKey?: Uint8Array }>;
  sign(input: { KeyId: string; Message: Uint8Array; MessageType: "RAW"; SigningAlgorithm: typeof AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM }): Promise<{
    KeyId?: string; SigningAlgorithm?: string; Signature?: Uint8Array;
  }>;
}
export interface SignerRuntimeConfig { keyArn: string; issuerId: string; keyId: string; audience: string; authKeyId: string; authSecret: string; authPreviousKeyId?: string; authPreviousSecret?: string; now?: () => number; }
export interface SignerNonceStore { claim(nonce: string): Promise<boolean>; }
export interface SignerRuntimeDependencies { kms: KmsRuntimePort; nonces: SignerNonceStore; }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});
function decodeBase64(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new TypeError("payload_encoding_invalid");
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
function encodeBase64(bytes: Uint8Array): string {
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary);
}
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
export function createAwsKmsMlDsa65RuntimeHandler(
  config: SignerRuntimeConfig, dependencies: SignerRuntimeDependencies,
): (request: Request) => Promise<Response> {
  const previousPairPresent = config.authPreviousKeyId !== undefined || config.authPreviousSecret !== undefined;
  if (!/^arn:(aws|aws-us-gov|aws-cn):kms:[a-z0-9-]+:\d{12}:key\/[0-9a-f-]{36}$/i.test(config.keyArn) ||
      !config.authSecret || new TextEncoder().encode(config.authSecret).length < 32 || !config.audience ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(config.authKeyId) ||
      (previousPairPresent && (!config.authPreviousKeyId || !config.authPreviousSecret ||
        new TextEncoder().encode(config.authPreviousSecret).length < 32 ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(config.authPreviousKeyId) ||
        config.authPreviousKeyId === config.authKeyId)))
    throw new TypeError("signer_runtime_configuration_invalid");
  const acceptedCredentials: Record<string, string> = { [config.authKeyId]: config.authSecret };
  if (config.authPreviousKeyId && config.authPreviousSecret)
    acceptedCredentials[config.authPreviousKeyId] = config.authPreviousSecret;
  const authConfig: SignerRequestAuthConfig = {
    secret: config.authSecret, keyId: config.authKeyId, acceptedCredentials,
    issuerId: config.issuerId, audience: config.audience, keyArn: config.keyArn, now: config.now,
  };
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    let rawBody: Uint8Array;
    try { rawBody = new Uint8Array(await request.arrayBuffer()); } catch { return json({ error: "unauthorized" }, 401); }
    try {
      const authenticated = await verifySignerRequestAuth(request, rawBody, authConfig, nonce => dependencies.nonces.claim(nonce));
      if (!authenticated) return json({ error: "unauthorized" }, 401);
    } catch { return json({ error: "unauthorized" }, 401); }
    if (request.method === "GET" && path === "/v1/descriptor") {
      try {
        const [description, publicKey] = await Promise.all([
          dependencies.kms.describeKey({ KeyId: config.keyArn }),
          dependencies.kms.getPublicKey({ KeyId: config.keyArn }),
        ]);
        const metadata = description.KeyMetadata;
        if (!metadata || metadata.Arn !== config.keyArn || metadata.KeySpec !== AWS_KMS_ML_DSA_65_KEY_SPEC ||
            metadata.KeyUsage !== "SIGN_VERIFY" || metadata.KeyState !== "Enabled" ||
            !metadata.SigningAlgorithms?.includes(AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM) ||
            publicKey.KeyId !== config.keyArn || publicKey.KeySpec !== AWS_KMS_ML_DSA_65_KEY_SPEC ||
            publicKey.KeyUsage !== "SIGN_VERIFY" ||
            !publicKey.SigningAlgorithms?.includes(AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM) ||
            !(publicKey.PublicKey instanceof Uint8Array) || publicKey.PublicKey.length === 0)
          return json({ error: "kms_key_profile_rejected" }, 503);
        const spki = new Uint8Array(publicKey.PublicKey);
        const descriptor: AwsKmsMlDsa65SignerDescriptor = {
          profile_id: "aston.sig.ml-dsa-65.v1", algorithm: "ML-DSA-65", key_spec: "ML_DSA_65",
          signing_algorithm: "ML_DSA_SHAKE_256", message_type: "RAW", issuer_id: config.issuerId,
          key_id: config.keyId, provider_key_ref: config.keyArn, public_key_spki_der_b64: encodeBase64(spki),
          public_key_fingerprint_sha256: await sha256Hex(spki),
        };
        return json(descriptor);
      } catch { return json({ error: "kms_metadata_unavailable" }, 503); }
    }
    if (request.method !== "POST" || path !== "/v1/sign") return json({ error: "not_found" }, 404);
    try {
      const body: unknown = JSON.parse(new TextDecoder().decode(rawBody));
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_request" }, 400);
      const item = body as Record<string, unknown>;
      if (typeof item.request_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.request_id) ||
          item.key_arn !== config.keyArn || item.message_type !== "RAW" ||
          item.signing_algorithm !== AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM)
        return json({ error: "request_profile_rejected" }, 400);
      const payload = decodeBase64(item.payload_b64);
      assertAwsKmsRawPayload(payload);
      const digest = await sha256Hex(payload);
      if (item.payload_sha256 !== digest) return json({ error: "payload_digest_mismatch" }, 400);
      if (!await dependencies.nonces.claim(item.request_id))
        return json({ error: "request_replay_rejected" }, 409);
      const result = await dependencies.kms.sign({
        KeyId: config.keyArn, Message: payload, MessageType: "RAW",
        SigningAlgorithm: AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM,
      });
      if (result.KeyId !== config.keyArn || result.SigningAlgorithm !== AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM ||
          !(result.Signature instanceof Uint8Array)) return json({ error: "kms_response_invalid" }, 503);
      assertMlDsa65Signature(result.Signature);
      return json({
        request_id: item.request_id, payload_sha256: digest, key_arn: config.keyArn,
        signing_algorithm: AWS_KMS_ML_DSA_65_SIGNING_ALGORITHM, message_type: "RAW",
        signature_b64: encodeBase64(result.Signature),
      });
    } catch { return json({ error: "signing_failed_closed" }, 503); }
  };
}
