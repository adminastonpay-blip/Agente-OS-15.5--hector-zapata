import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  createCloudflareAccessJwtVerifier,
  guardWithCloudflareAccess,
} from "../../../src/crypto/cloudflare-access-jwt.ts";

const now = 1_800_000_000_000;
const issuer = "https://aston.cloudflareaccess.com";
const audience = "aston-ml-dsa65-signer-staging";
const subject = "svc-aston-worker";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "access-key-01", alg: "RS256", use: "sig" };

function token(overrides = {}, key = privateKey, kid = "access-key-01") {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: issuer, aud: [audience], sub: subject,
    iat: Math.floor(now / 1000) - 5,
    nbf: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 300,
    ...overrides,
  })).toString("base64url");
  const input = header + "." + claims;
  return input + "." + sign("RSA-SHA256", Buffer.from(input), key).toString("base64url");
}
function verifier(fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
  status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
})) {
  return createCloudflareAccessJwtVerifier({
    issuer, audience, allowedSubjects: [subject], fetchImpl, now: () => now,
  });
}
function request(jwt) {
  return new Request("https://signer.example/v1/sign", {
    method: "POST",
    headers: jwt ? { "cf-access-jwt-assertion": jwt } : {},
    body: "{}",
  });
}

test("accepts a valid Cloudflare Access RS256 assertion for exact issuer, audience and subject", async () => {
  assert.equal(await verifier().verify(request(token())), true);
});

test("rejects a missing assertion and never calls the signer", async () => {
  let downstreamCalls = 0;
  const guarded = guardWithCloudflareAccess(async () => {
    downstreamCalls++;
    return new Response("signed");
  }, verifier());
  const response = await guarded(request(undefined));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "access_ingress_rejected" });
  assert.equal(downstreamCalls, 0);
});

test("rejects wrong issuer, audience and unapproved subject", async () => {
  const check = verifier();
  assert.equal(await check.verify(request(token({ iss: "https://attacker.example" }))), false);
  assert.equal(await check.verify(request(token({ aud: "another-app" }))), false);
  assert.equal(await check.verify(request(token({ sub: "unapproved-service" }))), false);
});

test("rejects expired, not-yet-valid and future-issued assertions", async () => {
  const check = verifier();
  assert.equal(await check.verify(request(token({ exp: Math.floor(now / 1000) - 1 }))), false);
  assert.equal(await check.verify(request(token({ nbf: Math.floor(now / 1000) + 60 }))), false);
  assert.equal(await check.verify(request(token({ iat: Math.floor(now / 1000) + 60 }))), false);
});

test("rejects invalid signatures and unknown signing key IDs", async () => {
  const { privateKey: otherPrivate } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const check = verifier();
  assert.equal(await check.verify(request(token({}, otherPrivate))), false);
  assert.equal(await check.verify(request(token({}, privateKey, "unknown-kid"))), false);
});

test("fails closed when the Access JWKS endpoint is unavailable", async () => {
  const check = verifier(async () => { throw new Error("network unavailable"); });
  assert.equal(await check.verify(request(token())), false);
});

test("fails closed on malformed tokens and malformed JWKS documents", async () => {
  assert.equal(await verifier().verify(request("not.a.valid.jwt.with.extra.parts")), false);
  const check = verifier(async () => new Response(JSON.stringify({ keys: [] }), { status: 200 }));
  assert.equal(await check.verify(request(token())), false);
});

test("does not use an expired JWKS cache when the issuer endpoint is unavailable", async () => {
  let clock = now;
  let fetchCalls = 0;
  const check = createCloudflareAccessJwtVerifier({
    issuer, audience, allowedSubjects: [subject],
    now: () => clock,
    fetchImpl: async () => {
      fetchCalls++;
      if (fetchCalls > 1) throw new Error("JWKS outage after cache expiry");
      return new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200, headers: { "cache-control": "public, max-age=1" },
      });
    },
  });
  assert.equal(await check.verify(request(token())), true);
  clock += 2_000;
  assert.equal(await check.verify(request(token())), false);
  assert.equal(fetchCalls, 2);
});

test("rejects an issuer URL containing a path instead of an exact Access team origin", () => {
  assert.throws(() => createCloudflareAccessJwtVerifier({
    issuer: issuer + "/unexpected", audience, allowedSubjects: [subject],
  }), /access_ingress_configuration_invalid/);
});
