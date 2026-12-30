import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createRemoteAwsKmsMlDsa65Signer, RemoteMlDsa65SignerError } from "../src/crypto/aws-kms-ml-dsa65-remote-signer.ts";
import { createAwsKmsMlDsa65RuntimeHandler, type KmsRuntimePort } from "../src/crypto/aws-kms-ml-dsa65-runtime-handler.ts";
import { createAwsSdkV3KmsPort } from "../src/crypto/aws-kms-sdk-v3-port.ts";
import { createSignerRequestAuthHeaders, verifySignerRequestAuth, type SignerRequestAuthConfig } from "../src/crypto/signer-request-auth.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
const arn = "arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012";
const spki = new Uint8Array([48, 1, 2, 3, 4]);
const signature = new Uint8Array(3309);
const secret = "aston-test-only-hmac-secret-at-least-32-bytes";
const issuerId = "aston-global-issuer";
const audience = "aston-ml-dsa65-signer-staging";
const keyId = "aston-ml-dsa65-staging-001";
const now = 1_800_000_000_000;
const authKeyId = "aston-hmac-v2";
const authConfig: SignerRequestAuthConfig = { secret, keyId: authKeyId, issuerId, audience, keyArn: arn, now: () => now };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const digest = async (bytes: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

function kms(overrides: Partial<KmsRuntimePort> = {}): KmsRuntimePort {
  return {
    async describeKey() { return { KeyMetadata: { Arn: arn, KeySpec: "ML_DSA_65", KeyUsage: "SIGN_VERIFY", KeyState: "Enabled", SigningAlgorithms: ["ML_DSA_SHAKE_256"] } }; },
    async getPublicKey() { return { KeyId: arn, KeySpec: "ML_DSA_65", KeyUsage: "SIGN_VERIFY", SigningAlgorithms: ["ML_DSA_SHAKE_256"], PublicKey: spki }; },
    async sign() { return { KeyId: arn, SigningAlgorithm: "ML_DSA_SHAKE_256", Signature: signature }; },
    ...overrides,
  };
}
function runtime(kmsPort = kms(), claim: (nonce: string) => Promise<boolean> = async () => true, runtimeNow = now) {
  return createAwsKmsMlDsa65RuntimeHandler(
    { keyArn: arn, issuerId, keyId, audience, authKeyId, authSecret: secret, now: () => runtimeNow },
    { kms: kmsPort, nonces: { claim } },
  );
}
async function signedRequest(method: "GET" | "POST", path: string, body = new Uint8Array(), overrides: Partial<SignerRequestAuthConfig> = {}) {
  const headers = await createSignerRequestAuthHeaders({ ...authConfig, ...overrides }, method, path, body,
    "123e4567-e89b-42d3-a456-426614174000");
  return new Request("https://signer.test" + path, {
    method, headers: { ...headers, "content-type": "application/json" },
    ...(method === "POST" ? { body: new TextDecoder().decode(body) } : {}),
  });
}
test("canonical HMAC vector is deterministic across identical inputs", async () => {
  const body = new TextEncoder().encode('{"sample":true}');
  const a = await createSignerRequestAuthHeaders(authConfig, "POST", "/v1/sign", body, "123e4567-e89b-42d3-a456-426614174000");
  const b = await createSignerRequestAuthHeaders(authConfig, "POST", "/v1/sign", body, "123e4567-e89b-42d3-a456-426614174000");
  assert.deepEqual(a, b);
  assert.match(a["x-aston-signature"], /^[0-9a-f]{64}$/);
  assert.equal(a["x-aston-body-sha256"], await digest(body));
});
test("active and previous HMAC credentials overlap by key id; unknown and retired ids fail closed", async () => {
  const previousSecret = "aston-previous-test-hmac-secret-32-bytes-min";
  const previousKeyId = "aston-hmac-v1";
  const activeConfig: SignerRequestAuthConfig = {
    ...authConfig,
    acceptedCredentials: { [authKeyId]: secret, [previousKeyId]: previousSecret },
  };
  const previousConfig: SignerRequestAuthConfig = {
    ...authConfig, keyId: previousKeyId, secret: previousSecret,
  };
  const make = async (config: SignerRequestAuthConfig, nonce: string) => {
    const headers = await createSignerRequestAuthHeaders(config, "GET", "/v1/descriptor", new Uint8Array(), nonce);
    return new Request("https://signer.test/v1/descriptor", { headers });
  };
  const accepted: string[] = [];
  const oldDuringOverlap = await make(previousConfig, "423e4567-e89b-42d3-a456-426614174000");
  assert.equal(await verifySignerRequestAuth(oldDuringOverlap, new Uint8Array(), activeConfig,
    async n => { accepted.push(n); return true; }), true);
  const activeRequest = await make(authConfig, "00000000-0000-4000-8000-000000000005");
  assert.equal(await verifySignerRequestAuth(activeRequest, new Uint8Array(), activeConfig,
    async n => { accepted.push(n); return true; }), true);
  const retired = await make(previousConfig, "623e4567-e89b-42d3-a456-426614174000");
  assert.equal(await verifySignerRequestAuth(retired, new Uint8Array(), authConfig, async () => true), false);
  const unknown = await make(authConfig, "00000000-0000-4000-8000-000000000007");
  unknown.headers.set("x-aston-auth-key-id", "unknown-key-id");
  assert.equal(await verifySignerRequestAuth(unknown, new Uint8Array(), activeConfig, async () => true), false);
  assert.equal(accepted.length, 2);
});
test("authenticated descriptor request validates caller before exposing public metadata", async () => {
  let metadataCalls = 0;
  const port = kms({
    async describeKey() { metadataCalls++; return { KeyMetadata: { Arn: arn, KeySpec: "ML_DSA_65", KeyUsage: "SIGN_VERIFY", KeyState: "Enabled", SigningAlgorithms: ["ML_DSA_SHAKE_256"] } }; },
  });
  const h = runtime(port);
  assert.equal((await h(new Request("https://signer.test/v1/descriptor"))).status, 401);
  assert.equal(metadataCalls, 0);
  const response = await h(await signedRequest("GET", "/v1/descriptor"));
  assert.equal(response.status, 200);
  const descriptor = await response.json() as any;
  assert.equal(descriptor.key_spec, "ML_DSA_65");
  assert.equal(descriptor.issuer_id, issuerId);
  assert.equal("private_key" in descriptor, false);
  assert.equal(metadataCalls, 1);
});
test("Worker bridge signs descriptor and sign requests with request-bound HMAC", async () => {
  const h = runtime(kms(), async () => true, Date.now());
  const remote = await createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", authSecret: secret, authKeyId, issuerId, keyId, audience, keyArn: arn,
    fetchImpl: (input, init) => h(new Request(input, init)),
  });
  const result = await remote.signRaw(new Uint8Array([1, 2, 3]));
  assert.equal(result.length, 3309);
});
test("wrong issuer, audience, KMS key, stale timestamp, and invalid MAC never invoke KMS", async () => {
  let calls = 0;
  const port = kms({
    async describeKey() { calls++; return { KeyMetadata: { Arn: arn, KeySpec: "ML_DSA_65", KeyUsage: "SIGN_VERIFY", KeyState: "Enabled", SigningAlgorithms: ["ML_DSA_SHAKE_256"] } }; },
    async getPublicKey() { calls++; return { KeyId: arn, KeySpec: "ML_DSA_65", KeyUsage: "SIGN_VERIFY", SigningAlgorithms: ["ML_DSA_SHAKE_256"], PublicKey: spki }; },
  });
  const h = runtime(port);
  const wrongCases = [
    await signedRequest("GET", "/v1/descriptor", new Uint8Array(), { issuerId: "attacker" }),
    await signedRequest("GET", "/v1/descriptor", new Uint8Array(), { audience: "other-service" }),
    await signedRequest("GET", "/v1/descriptor", new Uint8Array(), { keyArn: "arn:aws:kms:sa-east-1:123456789012:key/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }),
    await signedRequest("GET", "/v1/descriptor", new Uint8Array(), { now: () => now - 600_000 }),
  ];
  const badMac = await signedRequest("GET", "/v1/descriptor");
  badMac.headers.set("x-aston-signature", "0".repeat(64));
  for (const req of [...wrongCases, badMac]) assert.equal((await h(req)).status, 401);
  assert.equal(calls, 0);
});
test("body, path and method substitution and replay are rejected before KMS", async () => {
  let calls = 0;
  const port = kms({ async sign() { calls++; return { KeyId: arn, SigningAlgorithm: "ML_DSA_SHAKE_256", Signature: signature }; } });
  const h = runtime(port, async () => false);
  const payload = new Uint8Array([9, 8, 7]);
  const body = new TextEncoder().encode(JSON.stringify({
    request_id: "223e4567-e89b-42d3-a456-426614174000", payload_b64: b64(payload),
    payload_sha256: await digest(payload), message_type: "RAW",
    signing_algorithm: "ML_DSA_SHAKE_256", key_arn: arn,
  }));
  const original = await signedRequest("POST", "/v1/sign", body);
  const altered = new Request(original.url, { method: "POST", headers: original.headers, body: new TextEncoder().encode("{}") });
  assert.equal((await h(altered)).status, 401);
  const wrongPath = new Request("https://signer.test/v1/descriptor", { method: "POST", headers: original.headers, body });
  assert.equal((await h(wrongPath)).status, 401);
  const wrongMethod = new Request("https://signer.test/v1/sign", { method: "PUT", headers: original.headers });
  assert.equal((await h(wrongMethod)).status, 401);
  assert.equal((await h(original)).status, 401); // nonce store rejects claim
  assert.equal(calls, 0);
});
test("valid authenticated sign reaches KMS only after durable auth nonce claim", async () => {
  const events: string[] = [];
  const port = kms({ async sign() { events.push("kms"); return { KeyId: arn, SigningAlgorithm: "ML_DSA_SHAKE_256", Signature: signature }; } });
  const h = runtime(port, async () => { events.push("nonce"); return true; });
  const payload = new Uint8Array([1, 2, 3]);
  const body = new TextEncoder().encode(JSON.stringify({
    request_id: "223e4567-e89b-42d3-a456-426614174000", payload_b64: b64(payload),
    payload_sha256: await digest(payload), message_type: "RAW",
    signing_algorithm: "ML_DSA_SHAKE_256", key_arn: arn,
  }));
  const response = await h(await signedRequest("POST", "/v1/sign", body));
  assert.equal(response.status, 200);
  assert.deepEqual(events, ["nonce", "nonce", "kms"]);
});
test("KMS/network failure rejects; there is no alternate signing path", async () => {
  const failed = runtime(kms({ async sign() { throw new Error("KMS unavailable"); } }), async () => true, Date.now());
  const remote = await createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", authSecret: secret, authKeyId, issuerId, keyId, audience, keyArn: arn,
    fetchImpl: (input, init) => failed(new Request(input, init)),
  });
  await assert.rejects(remote.signRaw(new Uint8Array([1])), RemoteMlDsa65SignerError);
  await assert.rejects(createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", authSecret: secret, issuerId, keyId, audience, keyArn: arn,
    fetchImpl: async () => { throw new Error("network down"); },
  }), RemoteMlDsa65SignerError);
});
test("AWS SDK v3 adapter maps ASTON calls to exact KMS command constructors", async () => {
  const calls: unknown[] = [];
  class DescribeKeyCommand { readonly input: unknown; constructor(input: unknown) { this.input = input; } }
  class GetPublicKeyCommand { readonly input: unknown; constructor(input: unknown) { this.input = input; } }
  class SignCommand { readonly input: unknown; constructor(input: unknown) { this.input = input; } }
  const port = createAwsSdkV3KmsPort({
    async send(command: unknown) {
      calls.push(command);
      if (command instanceof DescribeKeyCommand) return { KeyMetadata: { Arn: arn } };
      if (command instanceof GetPublicKeyCommand) return { KeyId: arn, PublicKey: spki };
      return { KeyId: arn, SigningAlgorithm: "ML_DSA_SHAKE_256", Signature: signature };
    },
  }, { DescribeKeyCommand, GetPublicKeyCommand, SignCommand });
  await port.describeKey({ KeyId: arn });
  await port.getPublicKey({ KeyId: arn });
  await port.sign({ KeyId: arn, Message: new Uint8Array([1]), MessageType: "RAW", SigningAlgorithm: "ML_DSA_SHAKE_256" });
  assert.equal(calls.length, 3);
  assert.ok(calls[0] instanceof DescribeKeyCommand);
  assert.ok(calls[1] instanceof GetPublicKeyCommand);
  assert.ok(calls[2] instanceof SignCommand);
});
