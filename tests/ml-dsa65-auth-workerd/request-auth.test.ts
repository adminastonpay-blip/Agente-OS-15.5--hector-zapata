import { beforeEach, describe, expect, it } from "vitest";
import { SELF } from "cloudflare:test";
import { createSignerRequestAuthHeaders, type SignerRequestAuthConfig } from "../../src/crypto/signer-request-auth";

const config: SignerRequestAuthConfig = {
  secret: "aston-test-only-hmac-secret-at-least-32-bytes",
  keyId: "aston-hmac-v2",
  issuerId: "aston-global-issuer",
  audience: "aston-ml-dsa65-signer-staging",
  keyArn: "arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
  now: () => 1_800_000_000_000,
};
const vectorNonce = "123e4567-e89b-42d3-a456-426614174000";
const body = new TextEncoder().encode('{"sample":true}');

async function signed(nonce: string, payload = body) {
  const headers = await createSignerRequestAuthHeaders(config, "POST", "/v1/sign", payload, nonce);
  return new Request("https://aston-auth.test/v1/sign", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: new TextDecoder().decode(payload),
  });
}

describe("ML-DSA-65 request authentication in Cloudflare workerd", () => {
  it("matches the independently generated canonical HMAC-SHA-256 vector", async () => {
    const request = await signed(vectorNonce);
    expect(request.headers.get("x-aston-body-sha256"))
      .toBe("6eab1a47a6a52395808fcc801ca19d2a17d3289638d851ee6d43e369467364ec");
    expect(request.headers.get("x-aston-signature"))
      .toBe("1ac0f2bc287ac6678e2f9883bab2244288f80e2829a261be47c911ca43e3033c");
    const response = await SELF.fetch(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: true });
  });

  it("accepts the previous credential only during the configured overlap window", async () => {
    const previousConfig: SignerRequestAuthConfig = {
      ...config,
      keyId: "aston-hmac-v1",
      secret: "aston-previous-test-hmac-secret-32-bytes-min",
    };
    const headers = await createSignerRequestAuthHeaders(
      previousConfig, "POST", "/v1/sign", body, "823e4567-e89b-42d3-a456-426614174000",
    );
    const response = await SELF.fetch(new Request("https://aston-auth.test/v1/sign", {
      method: "POST", headers, body: new TextDecoder().decode(body),
    }));
    expect(response.status).toBe(200);
  });

  it("rejects body mutation in workerd before accepting the request", async () => {
    const original = await signed("223e4567-e89b-42d3-a456-426614174000");
    const altered = new Request(original.url, {
      method: "POST",
      headers: original.headers,
      body: '{"sample":false}',
    });
    const response = await SELF.fetch(altered);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ authenticated: false });
  });

  it("rejects replayed nonce in workerd", async () => {
    const nonce = "323e4567-e89b-42d3-a456-426614174000";
    const first = await SELF.fetch(await signed(nonce));
    const replay = await SELF.fetch(await signed(nonce));
    expect(first.status).toBe(200);
    expect(replay.status).toBe(401);
  });
});
