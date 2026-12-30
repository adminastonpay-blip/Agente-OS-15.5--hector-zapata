import assert from "node:assert/strict";
import test from "node:test";
import { createSignerRequestAuthHeaders, verifySignerRequestAuth } from "../../../src/crypto/signer-request-auth.ts";
import { createAwsLambdaHttpApiV2Handler } from "../../../src/crypto/aws-kms-lambda-http-adapter.ts";

const now = 1_800_000_000_000;
const config = {
  secret: "test-only-hmac-secret-material-at-least-32-bytes",
  keyId: "worker-hmac-v2",
  issuerId: "aston-issuer",
  audience: "aston-signer-workload",
  keyArn: "arn:aws:kms:us-east-1:123456789012:key/12345678-1234-4234-8234-123456789012",
  now: () => now,
};
const nonce = "123e4567-e89b-42d3-a456-426614174000";
function base64(bytes) { return Buffer.from(bytes).toString("base64"); }

async function invoke(bodyBytes, isBase64Encoded, tamper = false) {
  const signedHeaders = await createSignerRequestAuthHeaders(
    config, "POST", "/v1/sign", bodyBytes, nonce,
  );
  const bodyForEvent = isBase64Encoded
    ? base64(bodyBytes)
    : new TextDecoder("utf-8", { fatal: true }).decode(bodyBytes);
  const event = {
    version: "2.0",
    rawPath: "/v1/sign",
    rawQueryString: "",
    headers: { ...signedHeaders, host: "staging.execute-api.invalid", "content-type": "application/json" },
    body: tamper ? (isBase64Encoded ? base64(new Uint8Array([...bodyBytes, 0])) : bodyForEvent + " ") : bodyForEvent,
    isBase64Encoded,
    requestContext: { http: { method: "POST", protocol: "HTTP/1.1" } },
  };
  let verified = false;
  let claimed = 0;
  const adapter = createAwsLambdaHttpApiV2Handler(async request => {
    const raw = new Uint8Array(await request.arrayBuffer());
    verified = await verifySignerRequestAuth(request, raw, config, async () => { claimed++; return true; });
    return new Response("ok", { status: verified ? 200 : 401 });
  });
  const response = await adapter(event);
  return { response, verified, claimed };
}

test("HTTP API v2 base64 body decodes to the exact bytes covered by HMAC v2", async () => {
  const raw = Uint8Array.from([0, 1, 127, 128, 255, 10, 13]);
  const result = await invoke(raw, true);
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.verified, true);
  assert.equal(result.claimed, 1);
});

test("HTTP API v2 non-base64 UTF-8 JSON body round-trips to the exact signed bytes", async () => {
  const raw = new TextEncoder().encode('{"request_id":"123e4567-e89b-42d3-a456-426614174000","payload_b64":"AQID","message_type":"RAW"}');
  const result = await invoke(raw, false);
  assert.equal(result.response.statusCode, 200);
  assert.equal(result.verified, true);
  assert.equal(result.claimed, 1);
});

test("mutated integration body fails digest verification before nonce claim", async () => {
  const raw = new TextEncoder().encode('{"payload":"signed"}');
  const result = await invoke(raw, true, true);
  assert.equal(result.response.statusCode, 401);
  assert.equal(result.verified, false);
  assert.equal(result.claimed, 0);
});
