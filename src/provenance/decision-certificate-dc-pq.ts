/**
 * DC-PQ issuer for isolated execution and controlled signer adapters.
 *
 * This factory generates an in-memory ML-DSA-65 key and returns the public trust
 * record separately from the certificate. Production issuance MUST replace the
 * ephemeral key owner with an approved durable KMS/HSM signer; this module never
 * exports or persists private key bytes.
 */
import { generateAgentIdentity, signAction } from "../crypto/pq";
import { canonicalJson } from "./hash";
import type { DecisionCertificateMlDsa65TrustKey } from "./decision-certificate-verifier";

const DOMAIN = "ASTON:DecisionCertificate:DC-PQ\u0000";

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface DcPqDecisionFields {
  decision_id: string;
  question: string;
  outcome: string;
  evidence_hashes: string[];
  policy_version: string;
  ontology_version: string;
  model: string;
  input_hash: string;
  context_hash: string;
  tenant: string;
  actor: string;
  issued_at: number;
  replay_key: string;
}

export interface DcPqDecisionCertificate extends DcPqDecisionFields {
  certificate_version: "2.0";
  crypto_profile: "DC-PQ";
  issuer_id: string;
  key_id: string;
  sig_alg: "ML-DSA-65";
  signature: string;
}

export interface DcPqIssuedCertificate {
  certificate: DcPqDecisionCertificate;
  trustKey: DecisionCertificateMlDsa65TrustKey;
  /** Public DER-SPKI only; private CryptoKey remains inside the issuer closure. */
  exportPublicKeySpkiDerBase64(): Promise<string>;
}

/** Generate issuer key material, issue a DC-PQ certificate, and expose public trust only. */
export async function issueDcPqDecisionCertificate(
  fields: DcPqDecisionFields,
  identity: { issuer_id: string; key_id: string; valid_from?: string; valid_until?: string | null },
): Promise<DcPqIssuedCertificate> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(identity.issuer_id) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(identity.key_id)) {
    throw new TypeError("dc_pq_issuer_identity_invalid");
  }
  if (!Number.isSafeInteger(fields.issued_at) || fields.issued_at <= 0) {
    throw new TypeError("dc_pq_issued_at_invalid");
  }

  const generated = await generateAgentIdentity();
  if (generated.algorithm !== "ML-DSA-65" || !generated.signingKeys?.privateKey || !generated.signingKeys?.publicKey) {
    throw new Error("dc_pq_key_generation_failed");
  }
  const publicKeySpki = await crypto.subtle.exportKey("spki" as any, generated.signingKeys.publicKey) as ArrayBuffer;
  const publicDer = new Uint8Array(publicKeySpki);
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", generated.signingKeys.publicKey) as JsonWebKey;
  const unsigned: Omit<DcPqDecisionCertificate, "signature"> = {
    ...fields,
    certificate_version: "2.0",
    crypto_profile: "DC-PQ",
    issuer_id: identity.issuer_id,
    key_id: identity.key_id,
    sig_alg: "ML-DSA-65",
  };
  const payload = DOMAIN + canonicalJson(unsigned);
  const signed = await signAction(generated.signingKeys.privateKey, payload);
  if (signed.alg !== "ML-DSA-65") throw new Error("dc_pq_signer_algorithm_mismatch");

  const trustKey: DecisionCertificateMlDsa65TrustKey = {
    issuer_id: identity.issuer_id,
    key_id: identity.key_id,
    algorithm: "ML-DSA-65",
    public_key_spki_der_b64: base64(publicDer),
    public_key_jwk: publicKeyJwk,
    status: "active",
    valid_from: identity.valid_from ?? new Date(fields.issued_at - 60_000).toISOString(),
    valid_until: identity.valid_until ?? null,
    revoked_at: null,
    compromise_effective_at: null,
  };
  return {
    certificate: { ...unsigned, signature: signed.signature },
    trustKey,
    async exportPublicKeySpkiDerBase64() {
      return trustKey.public_key_spki_der_b64;
    },
  };
}
