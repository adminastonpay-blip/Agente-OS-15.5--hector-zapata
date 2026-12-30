import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { issueDurableDcPqDecisionCertificate } from "../src/provenance/decision-certificate-dc-pq-durable.ts";
import { canonicalJson } from "../src/provenance/hash.ts";
import type { DurableMlDsa65Signer } from "../src/crypto/ml-dsa65-signer-contract.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

function lengthBytes(length: number): number[] {
  if (length < 0x80) return [length];
  const bytes: number[] = [];
  while (length > 0) { bytes.unshift(length & 0xff); length >>>= 8; }
  return [0x80 | bytes.length, ...bytes];
}
function tlv(tag: number, content: number[]): number[] { return [tag, ...lengthBytes(content.length), ...content]; }
const oid = [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x03, 0x12];
const algorithm = tlv(0x30, tlv(0x06, oid));
const bitString = tlv(0x03, [0x00, ...new Array(1952).fill(0x5a)]);
const der = new Uint8Array(tlv(0x30, [...algorithm, ...bitString]));
function b64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
const descriptor = {
  profile_id: "aston.sig.ml-dsa-65.v1",
  algorithm: "ML-DSA-65",
  key_spec: "ML_DSA_65",
  signing_algorithm: "ML_DSA_SHAKE_256",
  message_type: "RAW",
  issuer_id: "issuer-alpha",
  key_id: "key-generation-001",
  provider_key_ref: "arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
  public_key_spki_der_b64: b64(der),
  public_key_fingerprint_sha256: await sha256(der),
};
const fields = {
  decision_id: "decision-001",
  question: "Can the action proceed?",
  outcome: "approved",
  evidence_hashes: ["a".repeat(64)],
  policy_version: "policy-1",
  ontology_version: "ontology-1",
  model: "aston-test",
  input_hash: "b".repeat(64),
  context_hash: "c".repeat(64),
  tenant: "tenant-alpha",
  actor: "operator-alpha",
  issued_at: Date.parse("2026-12-30T12:00:00.000Z"),
  replay_key: "replay-001",
};
function fakeSigner(overrides: Partial<DurableMlDsa65Signer> = {}) {
  const calls: Uint8Array[] = [];
  const signer: DurableMlDsa65Signer = {
    descriptor,
    async signRaw(payload) {
      calls.push(new Uint8Array(payload));
      return new Uint8Array(3309).fill(7);
    },
    ...overrides,
  };
  return { signer, calls };
}

test("durable DC-PQ issuer signs canonical domain-separated bytes using the injected signer", async () => {
  const { signer, calls } = fakeSigner();
  const issued = await issueDurableDcPqDecisionCertificate(signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-generation-001",
  });
  const { signature: _signature, ...unsigned } = issued.certificate;
  assert.equal(calls.length, 1);
  assert.equal(new TextDecoder().decode(calls[0]),
    "ASTON:DecisionCertificate:DC-PQ\u0000" + canonicalJson(unsigned));
  assert.equal(issued.certificate.sig_alg, "ML-DSA-65");
  assert.equal(issued.publicKeyRegistration.algorithm, "ML-DSA-65");
  assert.equal(issued.publicKeyRegistration.tenant_id, "tenant-alpha");
  assert.equal(issued.publicKeyRegistration.issuer_id, descriptor.issuer_id);
  assert.equal(issued.publicKeyRegistration.key_id, descriptor.key_id);
  assert.equal(issued.publicKeyRegistration.public_key_spki_der_b64, descriptor.public_key_spki_der_b64);
  assert.equal((await issued.exportPublicKeySpkiDerBase64()), descriptor.public_key_spki_der_b64);
  assert.equal(issued.certificate.signature.length > 0, true);
  assert.equal("private_key" in issued.publicKeyRegistration, false);
});

test("durable DC-PQ issuer rejects tenant, issuer, or key substitution before signing", async () => {
  const { signer, calls } = fakeSigner();
  await assert.rejects(issueDurableDcPqDecisionCertificate(signer, fields, {
    tenant_id: "tenant-beta", issuer_id: "issuer-alpha", key_id: "key-generation-001",
  }), /identity_mismatch/);
  await assert.rejects(issueDurableDcPqDecisionCertificate(signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-other", key_id: "key-generation-001",
  }), /identity_mismatch/);
  await assert.rejects(issueDurableDcPqDecisionCertificate(signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-other",
  }), /identity_mismatch/);
  assert.equal(calls.length, 0);
});

test("durable DC-PQ issuer fails closed when the signer fails or returns wrong signature length", async () => {
  const failing = fakeSigner({ async signRaw() { throw new Error("provider unavailable"); } });
  await assert.rejects(issueDurableDcPqDecisionCertificate(failing.signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-generation-001",
  }), /provider unavailable/);
  const malformed = fakeSigner({ async signRaw() { return new Uint8Array(3308); } });
  await assert.rejects(issueDurableDcPqDecisionCertificate(malformed.signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-generation-001",
  }), /signature_length_invalid/);
});

test("durable DC-PQ issuer rejects invalid SPKI or fingerprint before invoking signer", async () => {
  const { signer, calls } = fakeSigner({
    descriptor: { ...descriptor, public_key_fingerprint_sha256: "f".repeat(64) },
  });
  await assert.rejects(issueDurableDcPqDecisionCertificate(signer, fields, {
    tenant_id: "tenant-alpha", issuer_id: "issuer-alpha", key_id: "key-generation-001",
  }), /fingerprint_mismatch/);
  assert.equal(calls.length, 0);
});
