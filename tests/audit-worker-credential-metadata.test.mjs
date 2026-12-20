import test from "node:test";
import assert from "node:assert/strict";
import { auditCredentialMetadata, summarizeCredentialMetadata } from "../scripts/audit-worker-credential-metadata.mjs";

test("reports credential binding types and secret names without values", () => {
  const report = summarizeCredentialMetadata({
    result: {
      bindings: [
        { name: "API_KEY", type: "plain_text", text: "never-print-this" },
        { name: "API_KEY_NEXT", type: "secret_text" },
        { name: "AUDIT_SECRET", type: "secret_text" },
        { name: "DB", type: "d1" },
      ],
    },
  }, {
    result: [
      { name: "API_KEY_NEXT", type: "secret_text" },
      { name: "AUDIT_SECRET", type: "secret_text" },
    ],
  });

  assert.deepEqual(report.credentials, [
    { name: "API_KEY", bindingType: "plain_text", presentAsSecret: false, storageStatus: "plain_text" },
    { name: "API_KEY_NEXT", bindingType: "secret_text", presentAsSecret: true, storageStatus: "secret" },
    { name: "SENSOR_API_KEY", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
    { name: "PAYMENT_API_KEY", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
    { name: "AUDIT_SECRET", bindingType: "secret_text", presentAsSecret: true, storageStatus: "secret" },
  ]);
  assert.equal(JSON.stringify(report).includes("never-print-this"), false);
  assert.equal(report.nonCredentialBindingCount, 1);
});

test("handles empty or alternate Cloudflare secret-list shapes", () => {
  assert.deepEqual(
    summarizeCredentialMetadata({ bindings: [] }, { secrets: [] }).credentials,
    [
      { name: "API_KEY", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
      { name: "API_KEY_NEXT", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
      { name: "SENSOR_API_KEY", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
      { name: "PAYMENT_API_KEY", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
      { name: "AUDIT_SECRET", bindingType: null, presentAsSecret: false, storageStatus: "absent" },
    ],
  );
});

test("requests only metadata endpoints and never logs response bodies", async () => {
  const requested = [];
  const payloads = [
    { success: true, result: { bindings: [{ name: "API_KEY", type: "plain_text", text: "sensitive" }] } },
    { success: true, result: [{ name: "AUDIT_SECRET", type: "secret_text" }] },
  ];
  const report = await auditCredentialMetadata({
    accountId: "70e8821e0eeeccb401d9ba0b3f4dbfe8",
    scriptName: "agente-os-15-5-hector-zapata",
    apiToken: "test-token",
    fetchImpl: async (url, options) => {
      requested.push({ url, authorization: options.headers.Authorization });
      return { ok: true, json: async () => payloads[requested.length - 1] };
    },
  });

  assert.equal(requested.length, 2);
  assert.ok(requested.every((item) => item.authorization === "Bearer test-token"));
  assert.ok(requested.some((item) => item.url.endsWith("/settings")));
  assert.ok(requested.some((item) => item.url.endsWith("/secrets")));
  assert.equal(JSON.stringify(report).includes("sensitive"), false);
});

test("rejects invalid account or missing token before making a request", async () => {
  await assert.rejects(() => auditCredentialMetadata({
    accountId: "invalid", scriptName: "worker", apiToken: "token",
  }), /CLOUDFLARE_ACCOUNT_ID/);
  await assert.rejects(() => auditCredentialMetadata({
    accountId: "70e8821e0eeeccb401d9ba0b3f4dbfe8",
    scriptName: "worker",
    apiToken: "",
  }), /CLOUDFLARE_API_TOKEN/);
});

test("does not include Cloudflare error response bodies in thrown errors", async () => {
  await assert.rejects(() => auditCredentialMetadata({
    accountId: "70e8821e0eeeccb401d9ba0b3f4dbfe8",
    scriptName: "agente-os-15-5-hector-zapata",
    apiToken: "test-token",
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ secret: "must-not-leak" }),
    }),
  }), (error) => {
    assert.match(error.message, /HTTP 403/);
    assert.equal(error.message.includes("must-not-leak"), false);
    return true;
  });
});


test("classifies contradictory and incomplete storage metadata without exposing values", () => {
  const report = summarizeCredentialMetadata(
    { bindings: [
      { name: "API_KEY", type: "plain_text" },
      { name: "API_KEY_NEXT", type: "secret_text" },
      { name: "SENSOR_API_KEY", type: "plain_text" },
    ] },
    { secrets: [
      { name: "API_KEY", type: "secret_text" },
      { name: "PAYMENT_API_KEY", type: "secret_text" },
    ] },
  );
  const byName = Object.fromEntries(report.credentials.map((item) => [item.name, item]));
  assert.equal(byName.API_KEY.storageStatus, "conflicting_metadata");
  assert.equal(byName.API_KEY_NEXT.storageStatus, "inconsistent_metadata");
  assert.equal(byName.SENSOR_API_KEY.storageStatus, "plain_text");
  assert.equal(byName.PAYMENT_API_KEY.storageStatus, "inconsistent_metadata");
  assert.equal(byName.AUDIT_SECRET.storageStatus, "absent");
});
