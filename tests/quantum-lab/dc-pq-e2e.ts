import { issueDcPqDecisionCertificate } from "../../src/provenance/decision-certificate-dc-pq";
import { verifyDecisionCertificate } from "../../src/provenance/decision-certificate-verifier";
import { canonicalJson, sha256Hex } from "../../src/provenance/hash";

const enc = new TextEncoder();
const b64 = (bytes: Uint8Array) => {
  let value = "";
  for (const byte of bytes) value += String.fromCharCode(byte);
  return btoa(value);
};
const fromB64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

export async function runDcPqDecisionCertificateE2E() {
  const issuedAt = Date.now();
  const issued = await issueDcPqDecisionCertificate({
    decision_id: "dec_dc_pq_e2e_001",
    question: "Synthetic DC-PQ end-to-end validation",
    outcome: "allow",
    evidence_hashes: ["a".repeat(64)],
    policy_version: "policy-test-v1",
    ontology_version: "ontology-test-v1",
    model: "test-only",
    input_hash: "b".repeat(64),
    context_hash: "c".repeat(64),
    tenant: "tenant-A",
    actor: "operator-A",
    issued_at: issuedAt,
    replay_key: "d".repeat(64),
  }, { issuer_id: "aston-dc-pq-test-issuer", key_id: "dc-pq-test-key-001" });

  // Serialize and parse to exercise the exact transport envelope consumed by an independent verifier.
  const transported = JSON.parse(JSON.stringify(issued.certificate)) as Record<string, unknown>;
  const trustResolver = (key = issued.trustKey) => ({
    getPublicKey: async (issuerId: string, keyId: string) =>
      issuerId === key.issuer_id && keyId === key.key_id ? key : null,
    getTrustedTimestamp: async (certificate: Record<string, unknown>) => ({
      verified: true as const,
      timestamp: new Date(issuedAt + 1000).toISOString(),
      certificate_digest: await sha256Hex(canonicalJson(certificate)),
      source: "isolated-workerd-test-anchor",
    }),
  });

  const valid = await verifyDecisionCertificate(transported, trustResolver(), "tenant-A");
  const tampered = { ...transported, outcome: "deny" };
  const alteredBytes = fromB64(String(transported.signature));
  alteredBytes[0] ^= 1;
  const alteredSignature = { ...transported, signature: b64(alteredBytes) };
  const downgrade = { ...transported, sig_alg: "Ed25519" };
  const expiredKey = {
    ...issued.trustKey,
    valid_until: new Date(issuedAt - 1).toISOString(),
  };

  const tamperedResult = await verifyDecisionCertificate(tampered, trustResolver(), "tenant-A");
  const alteredResult = await verifyDecisionCertificate(alteredSignature, trustResolver(), "tenant-A");
  const downgradeResult = await verifyDecisionCertificate(downgrade, trustResolver(), "tenant-A");
  const expiredResult = await verifyDecisionCertificate(transported, trustResolver(expiredKey), "tenant-A");

  const checks = {
    generatedMlDsa65Key: issued.trustKey.algorithm === "ML-DSA-65",
    certificateProfileDcPq: transported.crypto_profile === "DC-PQ",
    signatureAlgorithmMlDsa65: transported.sig_alg === "ML-DSA-65",
    serializedTransportVerified: valid.verification === "VALID" && valid.signature_valid === true,
    alteredPayloadRejected: tamperedResult.verification === "INVALID" && tamperedResult.reason === "signature_invalid",
    alteredSignatureRejected: alteredResult.verification === "INVALID" && alteredResult.reason === "signature_invalid",
    expiredKeyRejected: expiredResult.verification === "INVALID" && expiredResult.reason === "key_not_valid_at_timestamp",
    ed25519DowngradeRejected: downgradeResult.verification === "INVALID" && downgradeResult.reason === "profile_algorithm_mismatch",
  };
  return {
    ok: Object.values(checks).every(Boolean),
    scope: "isolated-local-workerd-only",
    checks,
    verifierReasons: {
      valid: valid.reason,
      alteredPayload: tamperedResult.reason,
      alteredSignature: alteredResult.reason,
      expiredKey: expiredResult.reason,
      downgrade: downgradeResult.reason,
    },
    note: "The E2E uses ephemeral in-memory ML-DSA-65 keys in isolated workerd. It does not prove KMS/HSM custody, production key registry, external timestamp anchoring, or deployed runtime composition.",
  };
}
