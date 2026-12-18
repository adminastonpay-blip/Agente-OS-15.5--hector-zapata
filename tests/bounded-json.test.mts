import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedJson } from "../src/security/bounded-json.ts";

test("bounded JSON accepts valid UTF-8 JSON within the byte budget", async () => {
  const request = new Request("https://aston.internal/audit/append", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actor: "á", payload: { ok: true } }),
  });
  const result = await readBoundedJson<{ actor: string; payload: { ok: boolean } }>(request, 128);
  assert.deepEqual(result, { ok: true, value: { actor: "á", payload: { ok: true } } });
});

test("bounded JSON rejects oversized streamed bodies without Content-Length", async () => {
  const request = new Request("https://aston.internal/audit/append", {
    method: "POST",
    duplex: "half",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ payload: "x".repeat(128) })));
        controller.close();
      },
    }),
    duplex: "half",
  });
  const result = await readBoundedJson(request, 64);
  assert.deepEqual(result, { ok: false, reason: "too_large" });
});

test("bounded JSON rejects oversized declared bodies before reading", async () => {
  const request = new Request("https://aston.internal/audit/append", {
    method: "POST",
    headers: { "content-length": "1025" },
    body: "{}",
  });
  const result = await readBoundedJson(request, 1024);
  assert.deepEqual(result, { ok: false, reason: "too_large" });
});

test("bounded JSON rejects malformed JSON and invalid UTF-8", async () => {
  const malformed = await readBoundedJson(new Request("https://aston.internal", { method: "POST", body: "{" }), 32);
  assert.deepEqual(malformed, { ok: false, reason: "invalid_json" });

  const invalidUtf8 = new Request("https://aston.internal", {
    method: "POST",
    body: new Uint8Array([0xc3, 0x28]),
  });
  const invalid = await readBoundedJson(invalidUtf8, 32);
  assert.deepEqual(invalid, { ok: false, reason: "invalid_json" });
});

test("bounded JSON rejects invalid byte budgets", async () => {
  await assert.rejects(() => readBoundedJson(new Request("https://aston.internal"), 0), RangeError);
});
