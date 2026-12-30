/**
 * Worker-side authenticated bridge to the isolated AWS KMS signer workload.
 * The Worker holds only the endpoint and a service-authentication secret.
 * AWS credentials and ML-DSA private key material remain in AWS/KMS.
 */
import { createSignerRequestAuthHeaders } from "./signer-request-auth";
import {
  assertAwsKmsMlDsa65Descriptor, assertAwsKmsRawPayload, assertMlDsa65Signature,
  type AwsKmsMlDsa65SignerDescriptor, type DurableMlDsa65Signer,
} from "./ml-dsa65-signer-contract";

export class RemoteMlDsa65SignerError extends Error {
  constructor(readonly code: "SIGNER_CONFIG_INVALID" | "SIGNER_UNAVAILABLE" | "SIGNER_DESCRIPTOR_INVALID" | "SIGNER_RESPONSE_INVALID") {
    super(code); this.name = "RemoteMlDsa65SignerError";
  }
}
export interface RemoteMlDsa65SignerConfig {
  endpoint: string; authSecret: string; authKeyId: string; issuerId: string; keyId: string; audience: string; keyArn: string;
  fetchImpl?: typeof fetch; timeoutMs?: number;
}
function base64(bytes: Uint8Array): string {
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary);
}
function fromBase64(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
    throw new RemoteMlDsa65SignerError("SIGNER_RESPONSE_INVALID");
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function parseDescriptor(value: unknown, config: RemoteMlDsa65SignerConfig): AwsKmsMlDsa65SignerDescriptor {
  try { assertAwsKmsMlDsa65Descriptor(value); } catch { throw new RemoteMlDsa65SignerError("SIGNER_DESCRIPTOR_INVALID"); }
  if (value.issuer_id !== config.issuerId || value.key_id !== config.keyId)
    throw new RemoteMlDsa65SignerError("SIGNER_DESCRIPTOR_INVALID");
  return value;
}
export async function createRemoteAwsKmsMlDsa65Signer(config: RemoteMlDsa65SignerConfig): Promise<DurableMlDsa65Signer> {
  let endpoint: URL;
  try { endpoint = new URL(config.endpoint); } catch { throw new RemoteMlDsa65SignerError("SIGNER_CONFIG_INVALID"); }
  if (endpoint.protocol !== "https:" ||
      !config.authSecret || new TextEncoder().encode(config.authSecret).length < 32 ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(config.authKeyId) ||
      !config.audience ||
      !/^arn:(aws|aws-us-gov|aws-cn):kms:[a-z0-9-]+:\d{12}:key\/[0-9a-f-]{36}$/i.test(config.keyArn) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(config.issuerId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(config.keyId))
    throw new RemoteMlDsa65SignerError("SIGNER_CONFIG_INVALID");
  const request = config.fetchImpl ?? fetch;
  const call = async (path: string, body?: Uint8Array): Promise<Record<string, unknown>> => {
    try {
      const url = new URL(path, endpoint);
      const method = body === undefined ? "GET" : "POST";
      const bytes = body ?? new Uint8Array();
      const authHeaders = await createSignerRequestAuthHeaders(
        { secret: config.authSecret, keyId: config.authKeyId, issuerId: config.issuerId, audience: config.audience, keyArn: config.keyArn },
        method, url.pathname, bytes,
      );
      const response = await request(url, {
        method, headers: { ...authHeaders, "content-type": "application/json", accept: "application/json" },
        ...(body === undefined ? {} : { body: new TextDecoder().decode(body) }),
        signal: AbortSignal.timeout(config.timeoutMs ?? 5000), redirect: "error",
      });
      if (!response.ok) throw new Error("remote_signer_rejected");
      const value: unknown = await response.json();
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_json");
      return value as Record<string, unknown>;
    } catch { throw new RemoteMlDsa65SignerError("SIGNER_UNAVAILABLE"); }
  };
  const descriptor = parseDescriptor(await call("/v1/descriptor"), config);
  if (descriptor.provider_key_ref !== config.keyArn) throw new RemoteMlDsa65SignerError("SIGNER_DESCRIPTOR_INVALID");
  if (await sha256Hex(fromBase64(descriptor.public_key_spki_der_b64)) !== descriptor.public_key_fingerprint_sha256)
    throw new RemoteMlDsa65SignerError("SIGNER_DESCRIPTOR_INVALID");
  return Object.freeze({
    descriptor: Object.freeze(descriptor),
    async signRaw(payload: Uint8Array): Promise<Uint8Array> {
      assertAwsKmsRawPayload(payload);
      const bytes = new Uint8Array(payload);
      const digest = await sha256Hex(bytes);
      const requestId = crypto.randomUUID();
      const body = new TextEncoder().encode(JSON.stringify({
        request_id: requestId, payload_b64: base64(bytes), payload_sha256: digest,
        message_type: "RAW", signing_algorithm: "ML_DSA_SHAKE_256", key_arn: descriptor.provider_key_ref,
      }));
      const response = await call("/v1/sign", body);
      if (response.request_id !== requestId || response.payload_sha256 !== digest ||
          response.key_arn !== descriptor.provider_key_ref || response.signing_algorithm !== "ML_DSA_SHAKE_256" ||
          response.message_type !== "RAW")
        throw new RemoteMlDsa65SignerError("SIGNER_RESPONSE_INVALID");
      const signature = fromBase64(response.signature_b64);
      try { assertMlDsa65Signature(signature); } catch { throw new RemoteMlDsa65SignerError("SIGNER_RESPONSE_INVALID"); }
      return signature;
    },
  });
}
