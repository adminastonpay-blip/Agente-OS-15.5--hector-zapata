import test from "node:test";
import assert from "node:assert/strict";
import { createAwsLambdaHttpApiV2Handler } from "../src/crypto/aws-kms-lambda-http-adapter.ts";

const decode = (value: string) => Buffer.from(value, "base64").toString("utf8");
const event = (overrides: Record<string, unknown> = {}) => ({
  version: "2.0",
  rawPath: "/v1/descriptor",
  rawQueryString: "format=json",
  headers: { host: "signer.example", authorization: "Bearer test-token" },
  requestContext: { http: { method: "GET", protocol: "HTTP/1.1" } },
  ...overrides,
});

test("Lambda v2 adapter preserves method, path, query, and headers", async () => {
  let observed: Request | undefined;
  const handler = createAwsLambdaHttpApiV2Handler(async request => {
    observed = request;
    return Response.json({ ok: true });
  });
  const result = await handler(event());
  assert.equal(result.statusCode, 200);
  assert.equal(result.isBase64Encoded, true);
  assert.equal(observed?.method, "GET");
  assert.equal(new URL(observed!.url).pathname, "/v1/descriptor");
  assert.equal(new URL(observed!.url).search, "?format=json");
  assert.equal(observed?.headers.get("authorization"), "Bearer test-token");
  assert.deepEqual(JSON.parse(decode(result.body)), { ok: true });
});

test("Lambda v2 adapter decodes base64 request bodies and encodes binary responses", async () => {
  let received = new Uint8Array();
  const handler = createAwsLambdaHttpApiV2Handler(async request => {
    received = new Uint8Array(await request.arrayBuffer());
    return new Response(new Uint8Array([0, 255, 1]), {
      status: 201, headers: { "content-type": "application/octet-stream" },
    });
  });
  const result = await handler(event({
    rawPath: "/v1/sign", rawQueryString: "",
    requestContext: { http: { method: "POST" } },
    body: Buffer.from([9, 8, 7]).toString("base64"), isBase64Encoded: true,
  }));
  assert.deepEqual([...received], [9, 8, 7]);
  assert.equal(result.statusCode, 201);
  assert.deepEqual([...Buffer.from(result.body, "base64")], [0, 255, 1]);
});

test("malformed and unsupported events fail closed without invoking signer", async () => {
  let invoked = false;
  const handler = createAwsLambdaHttpApiV2Handler(async () => {
    invoked = true;
    return new Response("should not run");
  });
  for (const malformed of [
    event({ version: "1.0" }),
    event({ rawPath: "relative" }),
    event({ requestContext: {} }),
    event({ body: "%%%", isBase64Encoded: true, requestContext: { http: { method: "POST" } } }),
    event({ requestContext: { http: { method: "TRACE" } } }),
  ]) {
    const result = await handler(malformed);
    assert.equal(result.statusCode, 400);
    assert.equal(JSON.parse(decode(result.body)).error, "lambda_request_rejected");
  }
  assert.equal(invoked, false);
});

test("GET and HEAD bodies are rejected", async () => {
  const handler = createAwsLambdaHttpApiV2Handler(async () => new Response("unexpected"));
  const result = await handler(event({ body: "not-allowed" }));
  assert.equal(result.statusCode, 400);
});

test("signer runtime failures return 503 without exposing exception details", async () => {
  const handler = createAwsLambdaHttpApiV2Handler(async () => {
    throw new Error("sensitive KMS endpoint or credential detail");
  });
  const result = await handler(event());
  assert.equal(result.statusCode, 503);
  const body = JSON.parse(decode(result.body));
  assert.equal(body.error, "signer_runtime_unavailable");
  assert.equal(JSON.stringify(body).includes("sensitive"), false);
});
