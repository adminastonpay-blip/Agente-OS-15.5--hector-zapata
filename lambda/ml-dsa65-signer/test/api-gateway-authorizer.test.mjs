import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { createSignerRequestAuthHeaders } from "../../../src/crypto/signer-request-auth.ts";
import { createCloudflareAccessJwtVerifier } from "../../../src/crypto/cloudflare-access-jwt.ts";
import { createMlDsa65HttpApiV2Authorizer } from "../../../src/crypto/aws-apigateway-http-api-authorizer.ts";

const now = 1_800_000_000_000;
const issuer = "https://aston.cloudflareaccess.com";
const accessAudience = "aston-ml-dsa65-signer-staging";
const subject = "svc-aston-worker";
const secret = "test-only-hmac-secret-material-at-least-32-bytes";
const keyArn = "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-4234-8234-123456789012";
const signerConfig = {
  secret, keyId: "worker-hmac-v2", issuerId: "aston-issuer",
  audience: "aston-signer-workload", keyArn, now: () => now,
};
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "access-key-01", alg: "RS256", use: "sig" };

function token(overrides = {}, key = privateKey, kid = "access-key-01") {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: [accessAudience], sub: subject,
    iat: Math.floor(now / 1000) - 5, nbf: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300, ...overrides,
  })).toString("base64url");
  const input = header + "." + claims;
  return input + "." + sign("RSA-SHA256", Buffer.from(input), key).toString("base64url");
}
function verifier(fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
  status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
})) {
  return createCloudflareAccessJwtVerifier({
    issuer, audience: accessAudience, allowedSubjects: [subject], fetchImpl, now: () => now,
  });
}
async function event({ body = Buffer.from('{"payload":"fixture"}'), jwt = token(), path = "/v1/sign", method = "POST", mutateHeaders } = {}) {
  const nonce = "123e4567-e89b-42d3-a456-426614174000";
  const signed = await createSignerRequestAuthHeaders(
    signerConfig, method, path, body, nonce,
  );
  const headers = {
    ...signed,
    ...(jwt ? { "cf-access-jwt-assertion": jwt } : {}),
    host: "staging.execute-api.invalid",
    "content-type": "application/json",
  };
  mutateHeaders?.(headers);
  return {
    version: "2.0", type: "REQUEST", routeArn: "arn:aws:execute-api:us-east-1:123456789012:abc/staging/POST/v1/sign",
    routeKey: "POST /v1/sign", rawPath: path, rawQueryString: "",
    headers, requestContext: { http: { method, protocol: "HTTP/1.1" } },
  };
}
function authorizer() {
  return createMlDsa65HttpApiV2Authorizer({ accessVerifier: verifier(), signerAuth: signerConfig });
}

test("allows valid Access JWT and HMAC v2 metadata without requiring authorizer body", async () => {
  const result = await authorizer()(await event());
  assert.deepEqual(result, { isAuthorized: true });
});

test("denies missing or forged Access JWT before signer integration", async () => {
  const check = authorizer();
  assert.deepEqual(await check(await event({ jwt: null })), { isAuthorized: false });
  const { privateKey: attackerKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.deepEqual(await check(await event({ jwt: token({}, attackerKey) })), { isAuthorized: false });
});

test("denies missing, modified, stale, or unknown HMAC v2 envelope", async () => {
  const check = authorizer();
  assert.deepEqual(await check(await event({ mutateHeaders: h => { delete h["x-aston-signature"]; } })), { isAuthorized: false });
  assert.deepEqual(await check(await event({ mutateHeaders: h => { h["x-aston-signature"] = "0".repeat(64); } })), { isAuthorized: false });
  assert.deepEqual(await check(await event({ mutateHeaders: h => { h["x-aston-auth-key-id"] = "unknown-key"; } })), { isAuthorized: false });
  assert.deepEqual(await check(await event({ mutateHeaders: h => { h["x-aston-issued-at"] = "1700000000"; } })), { isAuthorized: false });
});

test("denies unsupported route, method mismatch, and query-string ambiguity", async () => {
  const check = authorizer();
  assert.deepEqual(await check(await event({ path: "/v1/other" })), { isAuthorized: false });
  assert.deepEqual(await check(await event({ path: "/v1/sign", method: "GET" })), { isAuthorized: false });
  const withQuery = await event();
  withQuery.rawQueryString = "mode=alternate";
  assert.deepEqual(await check(withQuery), { isAuthorized: false });
});

test("fails closed when Access JWKS cannot be fetched", async () => {
  const check = createMlDsa65HttpApiV2Authorizer({
    accessVerifier: verifier(async () => { throw new Error("jwks unavailable"); }),
    signerAuth: signerConfig,
  });
  assert.deepEqual(await check(await event()), { isAuthorized: false });
});
