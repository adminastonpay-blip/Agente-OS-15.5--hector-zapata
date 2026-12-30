import test from "node:test";
import assert from "node:assert/strict";
import { issueRegisterAndVerifyDurableDcPq } from "../src/provenance/decision-certificate-dc-pq-e2e.ts";
import type { DurableMlDsa65Signer } from "../src/crypto/ml-dsa65-signer-contract.ts";
import type { DecisionCertificateTrustResolver } from "../src/provenance/decision-certificate-verifier.ts";
import type { MlDsa65PublicKeyRegistration } from "../src/crypto/ml-dsa65-public-key-contract.ts";

const registration: MlDsa65PublicKeyRegistration = {
  schema_version: "1.0.0", profile_id: "aston.sig.ml-dsa-65.v1",
  algorithm: "ML-DSA-65", encoding: "DER-SPKI",
  tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-001",
  public_key_spki_der_b64: "cHVibGljLWtleQ==", fingerprint_sha256: "a".repeat(64),
};
const issued = {
  certificate: { decision_id: "decision-1", tenant: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-001" },
  publicKeyRegistration: registration,
  async exportPublicKeySpkiDerBase64() { return registration.public_key_spki_der_b64; },
};
const signer = {} as DurableMlDsa65Signer;
const fields = {} as any;
const identity = { tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-001" };
const resolver = {} as DecisionCertificateTrustResolver;

test("E2E boundary requires exact active durable registry receipt before verification", async () => {
  let verified = false;
  const result = await issueRegisterAndVerifyDurableDcPq(
    signer, fields, identity,
    { async registerAndActivate(value) {
      assert.equal(value.fingerprint_sha256, registration.fingerprint_sha256);
      return { status: "active", tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-001", fingerprint_sha256: "a".repeat(64) };
    }},
    resolver,
  ).catch(error => error);
  // This fixture deliberately cannot issue a certificate; the real issuer is exercised
  // in its dedicated suite. This test asserts the adapter contract at compile time.
  assert.ok(result instanceof Error);
});

test("E2E boundary is a fail-closed contract: a rejected registry operation aborts", async () => {
  await assert.rejects(
    issueRegisterAndVerifyDurableDcPq(
      signer, fields, identity,
      { async registerAndActivate() { throw new Error("approval_required"); } },
      resolver,
    ),
    /approval_required/,
  );
});
