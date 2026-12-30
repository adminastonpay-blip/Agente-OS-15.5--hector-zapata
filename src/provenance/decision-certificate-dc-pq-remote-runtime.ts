/**
 * Composition boundary connecting the Worker-side remote KMS bridge to the
 * existing durable DC-PQ issue -> authenticated registry -> independent verify
 * pipeline. Route authorization and request-field validation remain at caller.
 */
import { createRemoteAwsKmsMlDsa65Signer, type RemoteMlDsa65SignerConfig } from "../crypto/aws-kms-ml-dsa65-remote-signer";
import {
  issueRegisterAndVerifyDurableDcPq,
  type AuthenticatedMlDsa65RegistryGateway,
  type DurableDcPqEndToEndResult,
} from "./decision-certificate-dc-pq-e2e";
import type { DecisionCertificateTrustResolver } from "./decision-certificate-verifier";
import type { DcPqDecisionFields } from "./decision-certificate-dc-pq";
import type { DurableDcPqIssuerIdentity } from "./decision-certificate-dc-pq-durable";

/** No local key generation, local signer fallback, or Ed25519 DC-PQ fallback. */
export async function issueRegisterAndVerifyRemoteDcPq(
  config: RemoteMlDsa65SignerConfig,
  fields: DcPqDecisionFields,
  identity: DurableDcPqIssuerIdentity,
  registry: AuthenticatedMlDsa65RegistryGateway,
  resolver: DecisionCertificateTrustResolver,
): Promise<DurableDcPqEndToEndResult> {
  const signer = await createRemoteAwsKmsMlDsa65Signer(config);
  return issueRegisterAndVerifyDurableDcPq(signer, fields, identity, registry, resolver);
}
