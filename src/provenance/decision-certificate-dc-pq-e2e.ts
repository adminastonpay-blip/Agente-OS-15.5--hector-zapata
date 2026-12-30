/**
 * End-to-end DC-PQ orchestration boundary.
 *
 * The registry port MUST be backed by the authenticated issuer/key lifecycle
 * gateway. This module deliberately does not call a Durable Object directly,
 * mint approval tokens, or infer that a candidate key is trusted.
 */
import type { DurableMlDsa65Signer } from "../crypto/ml-dsa65-signer-contract";
import type { MlDsa65PublicKeyRegistration } from "../crypto/ml-dsa65-public-key-contract";
import {
  issueDurableDcPqDecisionCertificate,
  type DurableDcPqIssuerIdentity,
  type DurableDcPqIssuedCertificate,
} from "./decision-certificate-dc-pq-durable";
import {
  verifyDecisionCertificate,
  type DecisionCertificateTrustResolver,
  type DecisionCertificateTrustResult,
} from "./decision-certificate-verifier";
import type { DcPqDecisionFields } from "./decision-certificate-dc-pq";

export interface AuthenticatedMlDsa65RegistryGateway {
  /**
   * Performs KEY_REGISTERED and KEY_ACTIVATED through the authenticated,
   * two-person approval gateway. Must reject if issuer is not active.
   * Returns only after durable append and projection can be resolved.
   */
  registerAndActivate(
    registration: MlDsa65PublicKeyRegistration,
  ): Promise<{ status: "active"; tenant_id: string; issuer_id: string; key_id: string; fingerprint_sha256: string }>;
}

export interface DurableDcPqEndToEndResult {
  issued: DurableDcPqIssuedCertificate;
  verification: DecisionCertificateTrustResult;
}

/**
 * Issue -> authenticated durable key lifecycle -> independent trust resolution
 * and signature/timestamp verification. No success is returned unless the
 * registry confirms the exact key active and verifier returns VALID.
 */
export async function issueRegisterAndVerifyDurableDcPq(
  signer: DurableMlDsa65Signer,
  fields: DcPqDecisionFields,
  identity: DurableDcPqIssuerIdentity,
  registry: AuthenticatedMlDsa65RegistryGateway,
  resolver: DecisionCertificateTrustResolver,
): Promise<DurableDcPqEndToEndResult> {
  const issued = await issueDurableDcPqDecisionCertificate(signer, fields, identity);
  const registration = issued.publicKeyRegistration;
  const committed = await registry.registerAndActivate(registration);
  if (committed.status !== "active" ||
      committed.tenant_id !== identity.tenant_id ||
      committed.issuer_id !== identity.issuer_id ||
      committed.key_id !== identity.key_id ||
      committed.fingerprint_sha256 !== registration.fingerprint_sha256) {
    throw new Error("mldsa65_registry_activation_receipt_mismatch");
  }
  const verification = await verifyDecisionCertificate(
    issued.certificate,
    resolver,
    identity.tenant_id,
  );
  if (verification.verification !== "VALID" || verification.signature_valid !== true ||
      verification.key_status !== "active") {
    throw new Error("dc_pq_independent_verification_not_valid:" + verification.reason);
  }
  return { issued, verification };
}
