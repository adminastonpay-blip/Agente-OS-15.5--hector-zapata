#!/usr/bin/env node
/**
 * Independent offline verifier for an ASTON DC-PQ artifact.
 * Requires Node 20+ and OpenSSL 3.5+ with ML-DSA-65 support.
 *
 * Input JSON envelope:
 * {
 *   "certificate": { ... DC-PQ certificate including base64 signature ... },
 *   "public_key_spki_der_b64": "...",
 *   "expected_fingerprint_sha256": "..."
 * }
 *
 * This script never accepts or reads private key material.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

function fail(message) {
  console.error(`NO-GO: ${message}`);
  process.exit(2);
}
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function b64(value, label) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    fail(`${label} is not strict base64`);
  }
  return Buffer.from(value, "base64");
}
const file = process.argv[2];
const tamper = process.argv.includes("--tamper-payload");
if (!file) fail("usage: node scripts/verify-aston-dcpq-openssl.mjs <artifact.json> [--tamper-payload]");
let opensslVersion;
try { opensslVersion = execFileSync("openssl", ["version"], { encoding: "utf8" }).trim(); }
catch { fail("OpenSSL is not installed"); }
const match = opensslVersion.match(/OpenSSL\\s+(\\d+)\\.(\\d+)\\.(\\d+)/);
if (!match || Number(match[1]) < 3 || (Number(match[1]) === 3 && Number(match[2]) < 5)) {
  fail(`OpenSSL 3.5+ required; found ${opensslVersion}`);
}
let envelope;
try { envelope = JSON.parse(readFileSync(file, "utf8")); }
catch { fail("artifact JSON cannot be parsed"); }
const cert = envelope?.certificate;
if (!cert || cert.crypto_profile !== "DC-PQ" || cert.sig_alg !== "ML-DSA-65" ||
    cert.certificate_version !== "2.0" || typeof cert.signature !== "string") {
  fail("artifact is not a complete DC-PQ / ML-DSA-65 certificate");
}
const spki = b64(envelope.public_key_spki_der_b64, "public_key_spki_der_b64");
const signature = b64(cert.signature, "certificate.signature");
if (signature.length !== 3309) fail(`ML-DSA-65 signature must be 3309 bytes; got ${signature.length}`);
const fingerprint = createHash("sha256").update(spki).digest("hex");
if (fingerprint !== envelope.expected_fingerprint_sha256) fail("public-key fingerprint mismatch");
const { signature: _signature, ...unsigned } = cert;
const domain = Buffer.from("ASTON:DecisionCertificate:DC-PQ\\0", "utf8");
const payload = Buffer.concat([domain, Buffer.from(canonical(unsigned), "utf8")]);
if (payload.length > 4096) fail(`KMS RAW payload exceeds 4096 bytes (${payload.length})`);
const dir = mkdtempSync(join(tmpdir(), "aston-dcpq-verify-"));
try {
  const derPath = join(dir, "public.der");
  const pemPath = join(dir, "public.pem");
  const messagePath = join(dir, "message.bin");
  const signaturePath = join(dir, "signature.bin");
  writeFileSync(derPath, spki, { mode: 0o600 });
  writeFileSync(messagePath, tamper ? Buffer.concat([payload, Buffer.from([0x00])]) : payload, { mode: 0o600 });
  writeFileSync(signaturePath, signature, { mode: 0o600 });
  try {
    execFileSync("openssl", ["pkey", "-pubin", "-inform", "DER", "-in", derPath, "-pubout", "-out", pemPath], { stdio: "pipe" });
  } catch { fail("OpenSSL could not parse the supplied DER-SPKI public key"); }
  const result = spawnSync("openssl", [
    "pkeyutl", "-verify", "-pubin", "-inkey", pemPath,
    "-in", messagePath, "-sigfile", signaturePath,
  ], { encoding: "utf8" });
  if (tamper) {
    if (result.status === 0) fail("tampered payload unexpectedly verified");
    console.log("PASS: altered payload rejected by independent OpenSSL ML-DSA-65 verifier");
  } else {
    if (result.status !== 0) fail("OpenSSL ML-DSA-65 verification failed");
    console.log("PASS: OpenSSL ML-DSA-65 verification");
  }
  console.log(JSON.stringify({
    verifier: opensslVersion,
    algorithm: "ML-DSA-65 / FIPS 204",
    signature_bytes: signature.length,
    public_key_fingerprint_sha256: fingerprint,
    payload_bytes: payload.length,
    mode: tamper ? "negative-tamper-test" : "positive",
  }, null, 2));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
