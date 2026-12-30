import assert from "node:assert/strict";
import test from "node:test";

import { handler } from "../dist/handler.mjs";

test("built Lambda entrypoint fails closed when required runtime configuration is absent", async () => {
  const required = [
    "AWS_REGION",
    "ASTON_KMS_KEY_ARN",
    "ASTON_ISSUER_ID",
    "ASTON_KEY_ID",
    "ASTON_SIGNER_HMAC_SECRET",
    "ASTON_SIGNER_HMAC_KEY_ID",
    "ASTON_SIGNER_AUDIENCE",
    "ASTON_NONCE_TABLE_NAME",
    "ASTON_ACCESS_ISSUER",
    "ASTON_ACCESS_AUDIENCE",
    "ASTON_ACCESS_ALLOWED_SUBJECTS",
  ];
  const previous = new Map(required.map((name) => [name, process.env[name]]));

  try {
    for (const name of required) delete process.env[name];

    const response = await handler({});

    assert.equal(response.statusCode, 503);
    assert.equal(response.isBase64Encoded, true);
    assert.equal(response.headers["cache-control"], "no-store");
    assert.deepEqual(
      JSON.parse(Buffer.from(response.body, "base64").toString("utf8")),
      { error: "signer_runtime_unavailable" },
    );
    assert.equal(response.headers["content-type"], "application/json; charset=utf-8");
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
