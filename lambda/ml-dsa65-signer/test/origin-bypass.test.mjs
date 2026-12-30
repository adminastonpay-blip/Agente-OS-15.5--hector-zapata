import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { createCloudflareAccessJwtVerifier, guardWithCloudflareAccess } from "../../../src/crypto/cloudflare-access-jwt.ts";
import { createAwsKmsMlDsa65RuntimeHandler } from "../../../src/crypto/aws-kms-ml-dsa65-runtime-handler.ts";

const now = 1_800_000_000_000;
const issuer = "https://aston.cloudflareaccess.com";
const audience = "aston-ml-dsa65-signer-staging";
const subject = "svc-aston-worker";
const keyArn = "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-4234-8234-123456789012";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "access-key-01", alg: "RS256", use: "sig" };

function accessToken() {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "access-key-01" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: [audience], sub: subject,
    iat: Math.floor(now / 1000) - 5, nbf: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300,
  })).toString("base64url");
  const input = header + "." + claims;
  return input + "." + sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
}

test("direct-origin request with valid Access JWT but without Worker HMAC is rejected before nonce or KMS", async () => {
  let nonceClaims = 0;
  let kmsCalls = 0;
  const runtime = createAwsKmsMlDsa65RuntimeHandler({
    keyArn, issuerId: "aston-issuer", keyId: "aston-dcpq-key",
    audience: "aston-signer-workload", authKeyId: "worker-hmac-v2",
    authSecret: "test-only-secret-material-at-least-32-bytes",
    now: () => now,
  }, {
    nonces: { async claim() { nonceClaims++; return true; } },
    kms: {
      async describeKey() { kmsCalls++; throw new Error("must_not_call_kms"); },
      async getPublicKey() { kmsCalls++; throw new Error("must_not_call_kms"); },
      async sign() { kmsCalls++; throw new Error("must_not_call_kms"); },
    },
  });
  const verifier = createCloudflareAccessJwtVerifier({
    issuer, audience, allowedSubjects: [subject], now: () => now,
    fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
    }),
  });
  const guarded = guardWithCloudflareAccess(runtime, verifier);
  const body = JSON.stringify({
    request_id: "123e4567-e89b-42d3-a456-426614174000",
    payload_b64: Buffer.from("origin-bypass-probe").toString("base64"),
    payload_sha256: "0".repeat(64), key_arn: keyArn,
    message_type: "RAW", signing_algorithm: "ML_DSA_SHAKE_256",
  });
  const response = await guarded(new Request("https://origin.example/v1/sign", {
    method: "POST",
    headers: { "cf-access-jwt-assertion": accessToken(), "content-type": "application/json" },
    body,
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(nonceClaims, 0, "unauthenticated direct request must not consume replay state");
  assert.equal(kmsCalls, 0, "unauthenticated direct request must never reach KMS");
});
