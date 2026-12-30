import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";

const enc = new TextEncoder();
const b64u = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const json = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const tenant = "tenant-ml-dsa65-worker-e2e";
const issuerId = "issuer-worker-e2e";
const keyId = "key-worker-e2e";
const fingerprint = "a".repeat(64);
const publicKey = {
  profile_id: "aston.sig.ml-dsa-65.v1",
  algorithm: "ML-DSA-65",
  encoding: "DER-SPKI",
  public_key_spki_der_b64: Buffer.from([0x30, 0x00]).toString("base64"),
  fingerprint_sha256: fingerprint,
};

async function createAccessFixture() {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256",
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "aston-test-access-kid", alg: "RS256", use: "sig" });
  const issuer = "https://aston-test.cloudflareaccess.com";
  async function token(email: string, roles: string[]) {
    const header = json({ alg: "RS256", typ: "JWT", kid: "aston-test-access-kid" });
    const payload = json({
      iss: issuer, aud: ["aston-ml-dsa65-test-aud"], sub: email, email,
      exp: Math.floor(Date.now() / 1000) + 300,
      nbf: Math.floor(Date.now() / 1000) - 5,
      custom: { tenant, roles, clearance: "confidential" },
    });
    const input = header + "." + payload;
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, enc.encode(input));
    return input + "." + b64u(new Uint8Array(sig));
  }
  return { jwk, token };
}

function namespace(fetcher: (path: string, init?: RequestInit) => Promise<Response>) {
  return {
    idFromName(name: string) { return name; },
    get(_id: string) {
      return { fetch(input: Request | string, init?: RequestInit) {
        const url = new URL(typeof input === "string" ? input : input.url);
        return fetcher(url.pathname, init);
      }};
    },
  };
}

async function fixture() {
  const access = await createAccessFixture();
  const approverToken = await access.token("approver@aston.test", ["approver"]);
  const adminToken = await access.token("issuer-admin@aston.test", ["issuer_admin"]);
  const viewerToken = await access.token("viewer@aston.test", ["viewer"]);
  const executorToken = await access.token("executor@aston.test", ["executor"]);
  const ed = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const signing = b64u(new Uint8Array(await crypto.subtle.exportKey("pkcs8", ed.privateKey)));
  const verifying = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", ed.publicKey)));
  const events: any[] = [];

  const safety = namespace(async (path) => {
    if (path === "/rate-limit/check") return Response.json({ allowed: true, remaining: 39, reset_at: Date.now() + 60_000 });
    return Response.json({ ok: false }, { status: 404 });
  });
  const registry = namespace(async (path, init) => {
    if (path === "/v1/events/head") {
      return Response.json({ ok: true, version: events.length, event_hash: events.at(-1)?.event_hash ?? null });
    }
    if (path === "/v1/events/append") {
      const event = JSON.parse(String(init?.body));
      event.event_hash = (events.length + 1).toString(16).padStart(64, "0");
      events.push(event);
      return Response.json({ ok: true, version: event.version, event_hash: event.event_hash }, { status: 201 });
    }
    if (path === "/v1/keys/resolve") {
      const body = JSON.parse(String(init?.body));
      const registered = events.some(e => e.event_type === "KEY_REGISTERED" && e.key_id === body.key_id);
      const activated = events.some(e => e.event_type === "KEY_ACTIVATED" && e.key_id === body.key_id);
      if (!registered || !activated) return Response.json({ ok: false, error: "not_active" }, { status: 404 });
      return Response.json({ ok: true, key: {
        tenant_id: body.tenant_id, issuer_id: body.issuer_id, key_id: body.key_id,
        algorithm: "ML-DSA-65", fingerprint_sha256: fingerprint,
        public_key_spki_der_b64: publicKey.public_key_spki_der_b64, status: "active",
      }});
    }
    return Response.json({ ok: false }, { status: 404 });
  });

  const env: any = {
    DEPLOY_PROFILE: "ml-dsa65-worker-test",
    ACCESS_TEAM_DOMAIN: "aston-test",
    ACCESS_AUD: "aston-ml-dsa65-test-aud",
    SAFETY: safety,
    ML_DSA65_KEY_REGISTRY: registry,
    SAFETY_APPROVER_TOKEN_SIGNING_KEY_PKCS8_B64URL: signing,
    SAFETY_APPROVER_TOKEN_PUBLIC_KEY_B64URL: verifying,
    SAFETY_APPROVER_TOKEN_ISSUER: "aston-worker-integration-test",
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    if (url.pathname === "/cdn-cgi/access/certs") return Response.json({ keys: [access.jwk] });
    return originalFetch(input, init);
  };
  return {
    env, events, originalFetch,
    headers: {
      approver: { "Cf-Access-Jwt-Assertion": approverToken },
      issuerAdmin: { "Cf-Access-Jwt-Assertion": adminToken },
      viewer: { "Cf-Access-Jwt-Assertion": viewerToken },
      executor: { "Cf-Access-Jwt-Assertion": executorToken },
    },
  };
}

function command(eventType: "KEY_REGISTERED" | "KEY_ACTIVATED", eventId: string) {
  return {
    issuer_id: issuerId, key_id: keyId, event_type: eventType, event_id: eventId,
    effective_at: new Date().toISOString(), recorded_at: new Date().toISOString(),
    reason_code: "worker-integration-test",
    ...(eventType === "KEY_REGISTERED" ? { public_key: publicKey } : {}),
  };
}

async function call(env: any, path: string, body: unknown, headers: Record<string, string>) {
  return worker.fetch(new Request("https://aston.test" + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }), env);
}

test("full Worker pipeline permits approver -> issuer_admin -> active-key resolution with narrow roles", async () => {
  const f = await fixture();
  try {
    const approvalId1 = "worker-ref-register";
    const approval = await call(f.env, "/v1/ml-dsa65/keys/approve", {
      actor_id: "issuer-admin@aston.test", approval_id: approvalId1,
      command: command("KEY_REGISTERED", "worker-event-register"),
    }, f.headers.approver);
    assert.equal(approval.status, 201, await approval.clone().text());
    const approved = await approval.json() as any;

    const committed = await call(f.env, "/v1/ml-dsa65/keys/commit", {
      command: approved.approved_command, approval_id: approvalId1, approval_token: approved.approval_token,
    }, f.headers.issuerAdmin);
    assert.equal(committed.status, 201, await committed.clone().text());

    const approvalId2 = "worker-ref-activate";
    const activationApproval = await call(f.env, "/v1/ml-dsa65/keys/approve", {
      actor_id: "issuer-admin@aston.test", approval_id: approvalId2,
      command: command("KEY_ACTIVATED", "worker-event-activate"),
    }, f.headers.approver);
    assert.equal(activationApproval.status, 201, await activationApproval.clone().text());
    const activation = await activationApproval.json() as any;
    const activationCommit = await call(f.env, "/v1/ml-dsa65/keys/commit", {
      command: activation.approved_command, approval_id: approvalId2, approval_token: activation.approval_token,
    }, f.headers.issuerAdmin);
    assert.equal(activationCommit.status, 201, await activationCommit.clone().text());

    const resolved = await call(f.env, "/v1/ml-dsa65/keys/resolve", {
      issuer_id: issuerId, key_id: keyId, expected_fingerprint_sha256: fingerprint,
    }, f.headers.approver);
    assert.equal(resolved.status, 200, await resolved.clone().text());
    const result = await resolved.json() as any;
    assert.equal(result.key.algorithm, "ML-DSA-65");
    assert.equal(result.key.status, "active");
    assert.equal(f.events.length, 2);
    for (const event of f.events) {
      assert.match(event.actor.actor_id, /^access:[a-f0-9]{64}$/);
      assert.match(event.approval.approver_id, /^access:[a-f0-9]{64}$/);
      assert.notEqual(event.actor.actor_id, event.approval.approver_id);
    }
  } finally {
    globalThis.fetch = f.originalFetch;
  }
});

test("full Worker pipeline rejects viewer/executor roles and cross-role operations", async () => {
  const f = await fixture();
  try {
    const body = { actor_id: "issuer-admin@aston.test", approval_id: "worker-ref-denied",
      command: command("KEY_REGISTERED", "worker-event-denied") };
    assert.equal((await call(f.env, "/v1/ml-dsa65/keys/approve", body, f.headers.viewer)).status, 403);
    assert.equal((await call(f.env, "/v1/ml-dsa65/keys/approve", body, f.headers.executor)).status, 403);
    assert.equal((await call(f.env, "/v1/ml-dsa65/keys/commit", {
      command: {}, approval_id: "worker-ref-denied", approval_token: "invalid",
    }, f.headers.approver)).status, 403);
    assert.equal(f.events.length, 0);
  } finally {
    globalThis.fetch = f.originalFetch;
  }
});
