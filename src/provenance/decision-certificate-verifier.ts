/**
 * Independent DecisionCertificate verifier.
 * DC-1 remains the explicit Ed25519 compatibility profile.
 * DC-PQ is strict ML-DSA-65; a profile/algorithm mismatch is INVALID.
 */
import { canonicalJson, sha256Hex } from "./hash";

export type DecisionCertificateTrustStatus = "VALID" | "INVALID" | "INDETERMINATE";

interface DecisionCertificateTrustKeyBase {
  issuer_id: string;
  key_id: string;
  status: "active" | "retired" | "revoked";
  valid_from: string;
  valid_until: string | null;
  revoked_at: string | null;
  compromise_effective_at: string | null;
}
export interface DecisionCertificateEd25519TrustKey extends DecisionCertificateTrustKeyBase {
  algorithm: "Ed25519";
  public_key_raw_b64url: string;
}
export interface DecisionCertificateMlDsa65TrustKey extends DecisionCertificateTrustKeyBase {
  algorithm: "ML-DSA-65";
  public_key_spki_der_b64: string;
  /** Preferred portable public-key representation for Workers modern WebCrypto. */
  public_key_jwk?: JsonWebKey;
}
export type DecisionCertificateTrustKey =
  | DecisionCertificateEd25519TrustKey
  | DecisionCertificateMlDsa65TrustKey;

export interface DecisionCertificateTrustedTimestamp {
  verified: true;
  timestamp: string;
  certificate_digest: string;
  source: string;
}
export interface DecisionCertificateTrustResolver {
  getPublicKey(issuerId: string, keyId: string): Promise<DecisionCertificateTrustKey | null>;
  getTrustedTimestamp(certificate: Record<string, unknown>): Promise<DecisionCertificateTrustedTimestamp | null>;
}
export interface DecisionCertificateTrustResult {
  verification: DecisionCertificateTrustStatus;
  decision_id: string;
  signature_valid: boolean | null;
  key_status: DecisionCertificateTrustKey["status"] | "unknown";
  reason:
    | "verified" | "certificate_malformed" | "legacy_certificate"
    | "key_id_missing" | "issuer_id_missing" | "unsupported_signature_algorithm"
    | "unsupported_crypto_profile" | "profile_algorithm_mismatch"
    | "key_registry_unavailable" | "key_unknown" | "key_record_invalid"
    | "timestamp_unavailable" | "timestamp_invalid" | "tenant_mismatch"
    | "key_not_valid_at_timestamp" | "key_revoked_before_timestamp"
    | "key_revocation_time_ambiguous" | "signature_invalid"
    | "verification_dependency_unavailable";
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const DC1_DOMAIN = "ASTON:DecisionCertificate:DC-1\u0000";
const DCPQ_DOMAIN = "ASTON:DecisionCertificate:DC-PQ\u0000";
const ML_DSA_65_SIGNATURE_BYTES = 3309;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function decodeBase64(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value) || !value) {
    throw new TypeError("invalid_signature_encoding");
  }
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw new TypeError("invalid_public_key_encoding");
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=");
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function decodeBase64Der(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/.test(value)) {
    throw new TypeError("invalid_mldsa_public_key_encoding");
  }
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  if (!bytes.length) throw new TypeError("invalid_mldsa_public_key_encoding");
  return bytes;
}
function makeResult(
  decisionId: string,
  verification: DecisionCertificateTrustStatus,
  reason: DecisionCertificateTrustResult["reason"],
  keyStatus: DecisionCertificateTrustResult["key_status"] = "unknown",
  signatureValid: boolean | null = null,
): DecisionCertificateTrustResult {
  return { verification, decision_id: decisionId, signature_valid: signatureValid, key_status: keyStatus, reason };
}
function validKeyRecord(key: DecisionCertificateTrustKey, issuerId: string, keyId: string): boolean {
  const base = key.issuer_id === issuerId && key.key_id === keyId &&
    ["active", "retired", "revoked"].includes(key.status) &&
    typeof key.valid_from === "string" && Number.isFinite(Date.parse(key.valid_from)) &&
    (key.valid_until === null || (typeof key.valid_until === "string" && Number.isFinite(Date.parse(key.valid_until)))) &&
    (key.revoked_at === null || (typeof key.revoked_at === "string" && Number.isFinite(Date.parse(key.revoked_at)))) &&
    (key.compromise_effective_at === null ||
      (typeof key.compromise_effective_at === "string" && Number.isFinite(Date.parse(key.compromise_effective_at))));
  if (!base) return false;
  if (key.algorithm === "Ed25519") return typeof key.public_key_raw_b64url === "string";
  if (key.algorithm === "ML-DSA-65") return typeof key.public_key_spki_der_b64 === "string" ||
    (!!key.public_key_jwk && key.public_key_jwk.kty === "AKP");
  return false;
}

/** Verify against independently resolved key and independently anchored time. */
export async function verifyDecisionCertificate(
  certificate: unknown,
  resolver: DecisionCertificateTrustResolver,
  expectedTenant?: string,
): Promise<DecisionCertificateTrustResult> {
  if (!isRecord(certificate) ||
      typeof certificate.decision_id !== "string" || !ID.test(certificate.decision_id) ||
      typeof certificate.tenant !== "string" || !certificate.tenant ||
      typeof certificate.actor !== "string" || !certificate.actor ||
      typeof certificate.issued_at !== "number" || !Number.isFinite(certificate.issued_at)) {
    const id = isRecord(certificate) && typeof certificate.decision_id === "string" ? certificate.decision_id : "";
    return makeResult(id, "INVALID", "certificate_malformed");
  }
  const decisionId = certificate.decision_id;
  if (typeof certificate.signature !== "string" || !certificate.signature ||
      typeof certificate.sig_alg !== "string" || !certificate.sig_alg) {
    return makeResult(decisionId, "INDETERMINATE", "legacy_certificate");
  }
  if (expectedTenant !== undefined && certificate.tenant !== expectedTenant) {
    return makeResult(decisionId, "INDETERMINATE", "tenant_mismatch");
  }
  if (typeof certificate.issuer_id !== "string" || !ID.test(certificate.issuer_id)) {
    return makeResult(decisionId, "INDETERMINATE", "issuer_id_missing");
  }
  if (typeof certificate.key_id !== "string" || !ID.test(certificate.key_id)) {
    return makeResult(decisionId, "INDETERMINATE", "key_id_missing");
  }

  const profile = certificate.crypto_profile === undefined ? "DC-1" : certificate.crypto_profile;
  if (profile !== "DC-1" && profile !== "DC-PQ") {
    return makeResult(decisionId, "INDETERMINATE", "unsupported_crypto_profile");
  }
  const expectedAlgorithm = profile === "DC-PQ" ? "ML-DSA-65" : "Ed25519";
  if (certificate.sig_alg !== expectedAlgorithm) {
    return profile === "DC-PQ"
      ? makeResult(decisionId, "INVALID", "profile_algorithm_mismatch")
      : makeResult(decisionId, "INDETERMINATE", "unsupported_signature_algorithm");
  }
  if ((profile === "DC-1" && certificate.certificate_version !== "1.0") ||
      (profile === "DC-PQ" && certificate.certificate_version !== "2.0")) {
    return makeResult(decisionId, "INVALID", "certificate_malformed");
  }

  let key: DecisionCertificateTrustKey | null;
  try { key = await resolver.getPublicKey(certificate.issuer_id, certificate.key_id); }
  catch { return makeResult(decisionId, "INDETERMINATE", "key_registry_unavailable"); }
  if (!key) return makeResult(decisionId, "INDETERMINATE", "key_unknown");
  if (!validKeyRecord(key, certificate.issuer_id, certificate.key_id)) {
    return makeResult(decisionId, "INDETERMINATE", "key_record_invalid", key.status);
  }
  if (key.algorithm !== expectedAlgorithm) {
    return makeResult(decisionId, "INVALID", "profile_algorithm_mismatch", key.status, false);
  }

  let timestamp: DecisionCertificateTrustedTimestamp | null;
  try { timestamp = await resolver.getTrustedTimestamp(certificate); }
  catch { return makeResult(decisionId, "INDETERMINATE", "timestamp_unavailable", key.status); }
  if (!timestamp) return makeResult(decisionId, "INDETERMINATE", "timestamp_unavailable", key.status);

  const timestampMs = Date.parse(timestamp.timestamp);
  const issuedAtMs = certificate.issued_at;
  const validFromMs = Date.parse(key.valid_from);
  const validUntilMs = key.valid_until === null ? Number.POSITIVE_INFINITY : Date.parse(key.valid_until);
  let certificateDigest: string;
  try { certificateDigest = await sha256Hex(canonicalJson(certificate)); }
  catch { return makeResult(decisionId, "INVALID", "certificate_malformed", key.status); }
  if (timestamp.verified !== true || typeof timestamp.source !== "string" || !timestamp.source ||
      timestamp.certificate_digest !== certificateDigest || !DIGEST.test(timestamp.certificate_digest) ||
      !Number.isFinite(timestampMs) || timestampMs < issuedAtMs) {
    return makeResult(decisionId, "INVALID", "timestamp_invalid", key.status);
  }
  if (timestampMs < validFromMs || timestampMs > validUntilMs) {
    return makeResult(decisionId, "INVALID", "key_not_valid_at_timestamp", key.status);
  }
  if (key.status === "revoked" && key.revoked_at === null) {
    return makeResult(decisionId, "INDETERMINATE", "key_revocation_time_ambiguous", key.status);
  }
  if (key.revoked_at !== null && timestampMs >= Date.parse(key.revoked_at)) {
    return makeResult(decisionId, "INVALID", "key_revoked_before_timestamp", key.status);
  }
  if (key.compromise_effective_at !== null && timestampMs >= Date.parse(key.compromise_effective_at)) {
    return makeResult(decisionId, "INVALID", "key_revoked_before_timestamp", key.status);
  }
  if (key.status === "retired" && key.valid_until === null) {
    return makeResult(decisionId, "INDETERMINATE", "key_not_valid_at_timestamp", key.status);
  }

  try {
    const { signature: _signature, ...signedFields } = certificate;
    const canonicalBytes = new TextEncoder().encode(canonicalJson(signedFields));
    const domain = profile === "DC-PQ" ? DCPQ_DOMAIN : DC1_DOMAIN;
    const signingBytes = new Uint8Array([
      ...new TextEncoder().encode(domain),
      ...canonicalBytes,
    ]);
    const signatureBytes = decodeBase64(certificate.signature);
    if (profile === "DC-1") {
      if (signatureBytes.byteLength !== 64 || key.algorithm !== "Ed25519") {
        return makeResult(decisionId, "INVALID", "signature_invalid", key.status, false);
      }
      const publicKey = await crypto.subtle.importKey(
        "raw", decodeBase64Url(key.public_key_raw_b64url),
        { name: "Ed25519" }, false, ["verify"],
      );
      const valid = await crypto.subtle.verify({ name: "Ed25519" }, publicKey, signatureBytes, signingBytes);
      return valid
        ? makeResult(decisionId, "VALID", "verified", key.status, true)
        : makeResult(decisionId, "INVALID", "signature_invalid", key.status, false);
    }
    if (signatureBytes.byteLength !== ML_DSA_65_SIGNATURE_BYTES || key.algorithm !== "ML-DSA-65") {
      return makeResult(decisionId, "INVALID", "signature_invalid", key.status, false);
    }
    // Workers modern WebCrypto explicitly supports ML-DSA JWK (AKP) import.
    // Prefer that interoperable representation; retain SPKI for existing trust records.
    const publicKey = key.public_key_jwk
      ? await crypto.subtle.importKey("jwk", key.public_key_jwk, { name: "ML-DSA-65" } as any, false, ["verify"])
      : await crypto.subtle.importKey(
          "spki", decodeBase64Der(key.public_key_spki_der_b64),
          "ML-DSA-65" as any, false, ["verify"],
        );
    const valid = await crypto.subtle.verify(
      "ML-DSA-65" as any, publicKey, signatureBytes, signingBytes,
    );
    return valid
      ? makeResult(decisionId, "VALID", "verified", key.status, true)
      : makeResult(decisionId, "INVALID", "signature_invalid", key.status, false);
  } catch {
    return makeResult(decisionId, "INDETERMINATE", "verification_dependency_unavailable", key.status);
  }
}
