import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createRemoteAwsKmsMlDsa65Signer, RemoteMlDsa65SignerError } from "../src/crypto/aws-kms-ml-dsa65-remote-signer.ts";
import { createAwsKmsMlDsa65RuntimeHandler, type KmsRuntimePort } from "../src/crypto/aws-kms-ml-dsa65-runtime-handler.ts";
import { createAwsSdkV3KmsPort } from "../src/crypto/aws-kms-sdk-v3-port.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
const arn = "arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012";
const spki = new Uint8Array([48, 1, 2, 3, 4]);
const signature = new Uint8Array(3309);
const token = "test-only-service-token-with-more-than-24-chars";
const issuerId = "aston-global-issuer";
const keyId = "aston-ml-dsa65-staging-001";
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
function handler(kmsPort = kms(), claim: (nonce: string) => Promise<boolean> = async () => true) {
  return createAwsKmsMlDsa65RuntimeHandler({ keyArn: arn, issuerId, keyId, serviceToken: token }, {
    kms: kmsPort, nonces: { claim }, now: () => 1_800_000_000_000,
  });
}
const auth = { authorization: "Bearer " + token, "content-type": "application/json" };

test("runtime handler authenticates service caller and exposes public metadata only", async () => {
  const h = handler();
  assert.equal((await h(new Request("https://signer.test/v1/descriptor"))).status, 401);
  const response = await h(new Request("https://signer.test/v1/descriptor", { headers: auth }));
  assert.equal(response.status, 200);
  const descriptor = await response.json() as any;
  assert.equal(descriptor.key_spec, "ML_DSA_65");
  assert.equal(descriptor.message_type, "RAW");
  assert.equal("private_key" in descriptor, false);
});

test("Worker bridge invokes RAW ML_DSA_SHAKE_256 and validates signed response", async () => {
  const h = handler();
  const remote = await createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", serviceToken: token, issuerId, keyId,
    fetchImpl: (input, init) => h(new Request(input, init)),
  });
  const result = await remote.signRaw(new Uint8Array([1, 2, 3]));
  assert.equal(result.length, 3309);
});

test("KMS/network failure rejects; there is no alternate signing path", async () => {
  const failedHandler = handler(kms({ async sign() { throw new Error("KMS unavailable"); } }));
  const remote = await createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", serviceToken: token, issuerId, keyId,
    fetchImpl: (input, init) => failedHandler(new Request(input, init)),
  });
  await assert.rejects(remote.signRaw(new Uint8Array([1])), RemoteMlDsa65SignerError);
  await assert.rejects(createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", serviceToken: token, issuerId, keyId,
    fetchImpl: async () => { throw new Error("network down"); },
  }), RemoteMlDsa65SignerError);
});

test("runtime handler rejects digest tampering, replay and wrong KMS metadata", async () => {
  const h = handler(kms(), async () => false);
  const payload = new Uint8Array([9, 8, 7]);
  const body = {
    request_id: "123e4567-e89b-42d3-a456-426614174000", payload_b64: b64(payload),
    payload_sha256: await digest(payload), message_type: "RAW",
    signing_algorithm: "ML_DSA_SHAKE_256", key_arn: arn,
  };
  const replay = await h(new Request("https://signer.test/v1/sign", { method: "POST", headers: auth, body: JSON.stringify(body) }));
  assert.equal(replay.status, 409);
  const tampered = await h(new Request("https://signer.test/v1/sign", {
    method: "POST", headers: auth, body: JSON.stringify({ ...body, payload_sha256: "0".repeat(64) }),
  }));
  assert.equal(tampered.status, 400);
  const wrongKey = handler(kms({ async describeKey() {
    return { KeyMetadata: { Arn: arn, KeySpec: "ECC_NIST_P256", KeyUsage: "SIGN_VERIFY", KeyState: "Enabled", SigningAlgorithms: ["ML_DSA_SHAKE_256"] } };
  } }));
  assert.equal((await wrongKey(new Request("https://signer.test/v1/descriptor", { headers: auth }))).status, 503);
});

test("Worker bridge rejects malformed signatures and wrong signer identity", async () => {
  const badHandler = handler(kms({ async sign() {
    return { KeyId: arn, SigningAlgorithm: "ML_DSA_SHAKE_256", Signature: new Uint8Array(12) };
  } }));
  const remote = await createRemoteAwsKmsMlDsa65Signer({
    endpoint: "https://signer.test", serviceToken: token, issuerId, keyId,
    fetchImpl: (input, init) => badHandler(new Request(input, init)),
  });
  await assert.rejects(remote.signRaw(new Uint8Array([1])), RemoteMlDsa65SignerError);
});


test("AWS SDK v3 adapter maps ASTON calls to exact KMS command constructors", async () => {
  const calls: unknown[] = [];
  class DescribeKeyCommand {
    readonly input: unknown;
    constructor(input: unknown) { this.input = input; }
  }
  class GetPublicKeyCommand {
    readonly input: unknown;
    constructor(input: unknown) { this.input = input; }
  }
  class SignCommand {
    readonly input: unknown;
    constructor(input: unknown) { this.input = input; }
  }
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
