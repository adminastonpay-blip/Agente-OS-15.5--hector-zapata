/**
 * Durable DC-PQ issuer composition.
 *
 * Unlike the isolated quantum-lab issuer, this path accepts only an already
 * provisioned DurableMlDsa65Signer. It never generates, imports, exports, or
 * stores private key material. Provider provisioning and trust-registry writes
 * remain separate, explicitly authorized operations.
 */
import {
  assertAwsKmsMlDsa65Descriptor,
  assertMlDsa65Signature,
  type DurableMlDsa65Signer,
} from "../crypto/ml-dsa65-signer-contract";
import {
  assertMlDsa65PublicKeyRegistration,
  type MlDsa65PublicKeyRegistration,
} from "../crypto/ml-dsa65-public-key-contract";
import { canonicalJson } from "./hash";
import type {
  DcPqDecisionFields,
  DcPqDecisionCertificate,
} from "./decision-certificate-dc-pq";

const DOMAIN = "ASTON:DecisionCertificate:DC-PQ\u0000";

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export interface DurableDcPqIssuerIdentity {
  tenant_id: string;
  issuer_id: string;
  key_id: string;
}

/**
 * Issues a DC-PQ certificate through a durable signer and returns public trust
 * material for a separately authenticated registry workflow.
 */
export interface DurableDcPqIssuedCertificate {
  certificate: DcPqDecisionCertificate;
  /** Public registration candidate only; it is not an active trust assertion. */
  publicKeyRegistration: MlDsa65PublicKeyRegistration;
  exportPublicKeySpkiDerBase64(): Promise<string>;
}

export async function issueDurableDcPqDecisionCertificate(
  signer: DurableMlDsa65Signer,
  fields: DcPqDecisionFields,
  identity: DurableDcPqIssuerIdentity,
): Promise<DurableDcPqIssuedCertificate> {
  assertAwsKmsMlDsa65Descriptor(signer?.descriptor);
  if (!IDENTIFIER.test(identity.tenant_id) ||
      !IDENTIFIER.test(identity.issuer_id) ||
      !IDENTIFIER.test(identity.key_id) ||
      signer.descriptor.issuer_id !== identity.issuer_id ||
      signer.descriptor.key_id !== identity.key_id ||
      fields.tenant !== identity.tenant_id ||
      !Number.isSafeInteger(fields.issued_at) || fields.issued_at <= 0) {
    throw new TypeError("dc_pq_durable_issuer_identity_mismatch");
  }

  const registration = await assertMlDsa65PublicKeyRegistration({
    schema_version: "1.0.0",
    profile_id: signer.descriptor.profile_id,
    algorithm: signer.descriptor.algorithm,
    encoding: "DER-SPKI",
    tenant_id: identity.tenant_id,
    issuer_id: identity.issuer_id,
    key_id: identity.key_id,
    public_key_spki_der_b64: signer.descriptor.public_key_spki_der_b64,
    fingerprint_sha256: signer.descriptor.public_key_fingerprint_sha256,
  });

  const unsigned: Omit<DcPqDecisionCertificate, "signature"> = {
    ...fields,
    certificate_version: "2.0",
    crypto_profile: "DC-PQ",
    issuer_id: identity.issuer_id,
    key_id: identity.key_id,
    sig_alg: "ML-DSA-65",
  };
  const payload = new TextEncoder().encode(DOMAIN + canonicalJson(unsigned));
  const signature = await signer.signRaw(payload);
  assertMlDsa65Signature(signature);



  return {
    certificate: { ...unsigned, signature: base64(signature) },
    publicKeyRegistration: registration,
    async exportPublicKeySpkiDerBase64() {
      return registration.public_key_spki_der_b64;
    },
  };
}
