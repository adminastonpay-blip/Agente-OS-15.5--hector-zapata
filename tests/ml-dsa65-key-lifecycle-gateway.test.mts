import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { handleMlDsa65KeyLifecycle } from "../src/routes/ml-dsa65-key-lifecycle.ts";
import { canonicalizeJson } from "../src/core/attestation.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const tenant = "tenant-ml-dsa65";
const operator = { actor: "key-operator", method: "access", tenant, roles: ["issuer_admin"], clearance: "confidential" } as any;
const approver = { actor: "independent-approver", method: "access", tenant, roles: ["approver"], clearance: "confidential" } as any;
const auditor = { actor: "key-auditor", method: "access", tenant, roles: ["issuer_auditor"], clearance: "confidential" } as any;
const keyId = "mldsa65-key-001";
const issuerId = "issuer-primary";
function derLength(length: number): number[] {
  if (length < 0x80) return [length];
  const bytes: number[] = [];
  while (length > 0) { bytes.unshift(length & 0xff); length >>>= 8; }
  return [0x80 | bytes.length, ...bytes];
}
function tlv(tag: number, content: number[]): number[] { return [tag, ...derLength(content.length), ...content]; }
const ML_DSA_65_OID = [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x03, 0x12];
function validMlDsa65Spki(): Uint8Array {
  const algorithm = tlv(0x30, tlv(0x06, ML_DSA_65_OID));
  const bitString = tlv(0x03, [0x00, ...new Array(1952).fill(0x5a)]);
  return new Uint8Array(tlv(0x30, [...algorithm, ...bitString]));
}
const spkiBytes = validMlDsa65Spki();
const fingerprint = Buffer.from(await webcrypto.subtle.digest("SHA-256", spkiBytes)).toString("hex");
const publicKey = {
  profile_id: "aston.sig.ml-dsa-65.v1", algorithm: "ML-DSA-65", encoding: "DER-SPKI",
  public_key_spki_der_b64: Buffer.from(spkiBytes).toString("base64"), fingerprint_sha256: fingerprint,
};
const json = (data: unknown, status = 200) => Response.json(data, { status });
const request = (path: string, body: unknown) => new Request("https://aston.test" + path, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const record = value as Record<string, unknown>;
  return "{" + Object.keys(record).sort().map(k => JSON.stringify(k) + ":" + canonical(record[k])).join(",") + "}";
}
async function sha(value: unknown): Promise<string> {
  const bytes = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return Buffer.from(bytes).toString("hex");
}
async function fixture() {
  const pair = await webcrypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const signing = b64(new Uint8Array(await webcrypto.subtle.exportKey("pkcs8", pair.privateKey)));
  const verifying = b64(new Uint8Array(await webcrypto.subtle.exportKey("raw", pair.publicKey)));
  const events: any[] = [];
  const namespace = {
    idFromName(name: string) { return name; },
    get(_id: string) {
      return {
        async fetch(input: Request | string, init?: RequestInit) {
          const url = new URL(typeof input === "string" ? input : input.url);
          if (url.pathname === "/v1/events/head") {
            const last = events[events.length - 1];
            return Response.json({ ok: true, version: events.length, event_hash: last?.event_hash ?? null });
          }
          if (url.pathname === "/v1/events/append") {
            const event = JSON.parse(String(init?.body));
            if (events.some(e => e.approval.reference === event.approval.reference))
              return Response.json({ ok: false, error: "mldsa65_approval_reference_replayed" }, { status: 409 });
            if (event.version !== events.length + 1 || event.previous_event_hash !== (events.at(-1)?.event_hash ?? null))
              return Response.json({ ok: false, error: "mldsa65_registry_sequence_conflict" }, { status: 409 });
            const sameKey = events.filter(e => e.tenant_id === event.tenant_id && e.issuer_id === event.issuer_id && e.key_id === event.key_id);
            if (event.event_type !== "KEY_REGISTERED" && !sameKey.some(e => e.event_type === "KEY_REGISTERED"))
              return Response.json({ ok: false, error: "mldsa65_registry_key_transition_invalid" }, { status: 409 });
            if (event.event_type === "KEY_REGISTERED" && sameKey.length)
              return Response.json({ ok: false, error: "mldsa65_registry_key_transition_invalid" }, { status: 409 });
            if (event.event_type === "KEY_ACTIVATED" && sameKey.some(e => e.event_type === "KEY_ACTIVATED"))
              return Response.json({ ok: false, error: "mldsa65_registry_key_transition_invalid" }, { status: 409 });
            if (event.event_type === "KEY_REVOKED" && !sameKey.some(e => e.event_type === "KEY_ACTIVATED"))
              return Response.json({ ok: false, error: "mldsa65_registry_key_transition_invalid" }, { status: 409 });
            const { approval, ...rest } = event;
            const expected = await sha({ ...rest, approval: { approver_id: approval.approver_id, reference: approval.reference } });
            if (expected !== approval.command_digest)
              return Response.json({ ok: false, error: "mldsa65_approved_command_digest_mismatch" }, { status: 403 });
            event.event_hash = await sha(event);
            events.push(event);
            return Response.json({ ok: true, version: event.version, event_hash: event.event_hash }, { status: 201 });
          }
          if (url.pathname === "/v1/keys/resolve") {
            const body = JSON.parse(String(init?.body));
            const found = events.filter(e => e.tenant_id === body.tenant_id && e.issuer_id === body.issuer_id && e.key_id === body.key_id);
            const registered = found.find(e => e.event_type === "KEY_REGISTERED");
            if (!registered) return Response.json({ ok: false, error: "mldsa65_key_unknown" }, { status: 404 });
            const active = found.some(e => e.event_type === "KEY_ACTIVATED");
            const revoked = found.some(e => e.event_type === "KEY_REVOKED");
            if (!active) return Response.json({ ok: false, error: "mldsa65_registry_key_not_activated" }, { status: 409 });
            return Response.json({ ok: true, key: {
              tenant_id: body.tenant_id, issuer_id: body.issuer_id, key_id: body.key_id,
              algorithm: "ML-DSA-65", fingerprint_sha256: registered.public_key.fingerprint_sha256,
              public_key_spki_der_b64: registered.public_key.public_key_spki_der_b64,
              status: revoked ? "revoked" : "active",
            } });
          }
          return Response.json({ ok: false, error: "not_found" }, { status: 404 });
        },
      };
    },
  };
  const env: any = {
    ML_DSA65_KEY_REGISTRY: namespace,
    SAFETY_APPROVER_TOKEN_SIGNING_KEY_PKCS8_B64URL: signing,
    SAFETY_APPROVER_TOKEN_PUBLIC_KEY_B64URL: verifying,
    SAFETY_APPROVER_TOKEN_ISSUER: "aston-ml-dsa65-test",
  };
  return { env, events, signing };
}
const command = (event_type: string, event_id: string, overrides: Record<string, unknown> = {}) => ({
  issuer_id: issuerId, key_id: keyId, event_type, event_id,
  effective_at: new Date().toISOString(), recorded_at: new Date().toISOString(),
  reason_code: "controlled-key-lifecycle-test",
  ...(event_type === "KEY_REGISTERED" ? { public_key: publicKey } : {}),
  ...overrides,
});
async function approve(env: any, cmd: unknown, approvalId: string, approverIdentity = approver, actorId = operator.actor) {
  const response = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/approve",
    request("/v1/ml-dsa65/keys/approve", { actor_id: actorId, approval_id: approvalId, command: cmd }),
    env, approverIdentity, json);
  const body = await response!.json() as any;
  return { response, body };
}
async function commit(env: any, approved: any, token: string, approvalId: string, identity = operator) {
  return handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/commit",
    request("/v1/ml-dsa65/keys/commit", { command: approved, approval_id: approvalId, approval_token: token }),
    env, identity, json);
}
async function approvedCommand(env: any, cmd: unknown, approvalId: string) {
  const result = await approve(env, cmd, approvalId);
  assert.equal(result.response?.status, 201);
  return result.body;
}

test("ML-DSA-65 runtime gateway approves, commits, activates only registered keys, and resolves active ML-DSA key", async () => {
  const { env, events } = await fixture();
  const registration = await approvedCommand(env, command("KEY_REGISTERED", "register-001"), "ref-register-001");
  assert.equal((await commit(env, registration.approved_command, registration.approval_token, "ref-register-001"))?.status, 201);
  const activation = await approvedCommand(env, command("KEY_ACTIVATED", "activate-001"), "ref-activate-001");
  assert.equal((await commit(env, activation.approved_command, activation.approval_token, "ref-activate-001"))?.status, 201);
  const resolved = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/resolve",
    request("/v1/ml-dsa65/keys/resolve", { issuer_id: issuerId, key_id: keyId, expected_fingerprint_sha256: fingerprint }),
    env, auditor, json);
  assert.equal(resolved?.status, 200);
  const result = await resolved!.json() as any;
  assert.equal(result.key.algorithm, "ML-DSA-65");
  assert.equal(result.key.status, "active");
  const wrongFingerprint = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/resolve",
    request("/v1/ml-dsa65/keys/resolve", { issuer_id: issuerId, key_id: keyId, expected_fingerprint_sha256: "b".repeat(64) }),
    env, auditor, json);
  assert.equal(wrongFingerprint?.status, 403);
  assert.equal(events.length, 2);
});

test("gateway rejects auto-approval and cross-tenant approval token use", async () => {
  const { env } = await fixture();
  const self = await approve(env, command("KEY_REGISTERED", "self-001"), "ref-self", approver, approver.actor);
  assert.equal(self.response?.status, 403);
  const pending = await approvedCommand(env, command("KEY_REGISTERED", "cross-001"), "ref-cross");
  const otherTenant = { ...operator, tenant: "tenant-other" };
  assert.equal((await commit(env, pending.approved_command, pending.approval_token, "ref-cross", otherTenant))?.status, 403);
});

test("gateway rejects changed command digest and altered public-key fingerprint", async () => {
  const { env, events } = await fixture();
  const pending = await approvedCommand(env, command("KEY_REGISTERED", "tamper-001"), "ref-tamper");
  const altered = { ...pending.approved_command, reason_code: "tampered" };
  assert.equal((await commit(env, altered, pending.approval_token, "ref-tamper"))?.status, 403);
  const badKey = { ...pending.approved_command, public_key: { ...publicKey, fingerprint_sha256: "b".repeat(64) } };
  assert.equal((await commit(env, badKey, pending.approval_token, "ref-tamper"))?.status, 403);
  assert.equal(events.length, 0);
});

test("registry refuses activation before registration and gateway surfaces durable failure closed", async () => {
  const { env, events } = await fixture();
  const activation = await approvedCommand(env, command("KEY_ACTIVATED", "activate-first"), "ref-activate-first");
  assert.equal((await commit(env, activation.approved_command, activation.approval_token, "ref-activate-first"))?.status, 409);
  assert.equal(events.length, 0);
  const failingNamespace = { idFromName: () => "x", get: () => ({ fetch: async () => { throw new Error("durable registry offline"); } }) };
  const failingEnv = { ...env, ML_DSA65_KEY_REGISTRY: failingNamespace };
  assert.equal((await approve(failingEnv, command("KEY_REGISTERED", "do-fail"), "ref-do-fail")).response?.status, 503);
  const approvedBeforeOutage = await approvedCommand(env, command("KEY_REGISTERED", "append-fail"), "ref-append-fail");
  assert.equal((await commit(failingEnv, approvedBeforeOutage.approved_command,
    approvedBeforeOutage.approval_token, "ref-append-fail"))?.status, 503);
});

test("gateway rejects approval token replay and revoked or unknown key resolution", async () => {
  const { env } = await fixture();
  const pending = await approvedCommand(env, command("KEY_REGISTERED", "replay-001"), "ref-replay");
  assert.equal((await commit(env, pending.approved_command, pending.approval_token, "ref-replay"))?.status, 201);
  assert.equal((await commit(env, pending.approved_command, pending.approval_token, "ref-replay"))?.status, 409);
  const unknown = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/resolve",
    request("/v1/ml-dsa65/keys/resolve", { issuer_id: issuerId, key_id: "unknown-key" }), env, auditor, json);
  assert.equal(unknown?.status, 404);
  const activate = await approvedCommand(env, command("KEY_ACTIVATED", "replay-activate"), "ref-replay-activate");
  assert.equal((await commit(env, activate.approved_command, activate.approval_token, "ref-replay-activate"))?.status, 201);
  const revoke = await approvedCommand(env, command("KEY_REVOKED", "revoke-001"), "ref-revoke");
  assert.equal((await commit(env, revoke.approved_command, revoke.approval_token, "ref-revoke"))?.status, 201);
  const revoked = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/resolve",
    request("/v1/ml-dsa65/keys/resolve", { issuer_id: issuerId, key_id: keyId }), env, auditor, json);
  assert.equal(revoked?.status, 403);
});

test("gateway rejects expired approver tokens and missing dedicated registry binding", async () => {
  const { env, signing } = await fixture();
  const pending = await approvedCommand(env, command("KEY_REGISTERED", "expired-001"), "ref-expired");
  const parts = pending.approval_token.split(".");
  const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  claims.exp = Math.floor(Date.now() / 1000) - 1;
  const encode = (value: unknown) => Buffer.from(canonicalizeJson(value)).toString("base64url");
  const header = parts[0];
  const payload = encode(claims);
  const input = header + "." + payload;
  const privateKey = await webcrypto.subtle.importKey("pkcs8", Buffer.from(signing, "base64url"), { name: "Ed25519" }, false, ["sign"]);
  const signature = Buffer.from(await webcrypto.subtle.sign({ name: "Ed25519" }, privateKey, new TextEncoder().encode(input))).toString("base64url");
  assert.equal((await commit(env, pending.approved_command, input + "." + signature, "ref-expired"))?.status, 403);
  const missing = { ...env, ML_DSA65_KEY_REGISTRY: undefined };
  assert.equal((await approve(missing, command("KEY_REGISTERED", "missing-binding"), "ref-missing")).response?.status, 503);
  const unavailable = { ...env, ML_DSA65_KEY_REGISTRY: { idFromName: () => "x", get: () => ({ fetch: async () => { throw new Error("registry resolver offline"); } }) } };
  const resolutionFailure = await handleMlDsa65KeyLifecycle("/v1/ml-dsa65/keys/resolve",
    request("/v1/ml-dsa65/keys/resolve", { issuer_id: issuerId, key_id: keyId }), unavailable, auditor, json);
  assert.equal(resolutionFailure?.status, 503);
});

test("runtime gateway has no Ed25519 signing or downgrade path", () => {
  const source = readFileSync(new URL("../src/routes/ml-dsa65-key-lifecycle.ts", import.meta.url), "utf8");
  assert.equal(source.includes("Ed25519"), false);
  assert.equal(source.includes("ML-DSA-65"), true);
});

test("gateway binds requester attribution to the authenticated issuer_admin at commit", async () => {
  const { env, events } = await fixture();
  const declaredRequester = "claimed-issuer-admin";
  const approvalId = "ref-requester-identity-binding";
  const pending = await approve(
    env, command("KEY_REGISTERED", "requester-binding-001"),
    approvalId, approver, declaredRequester,
  );
  assert.equal(pending.response?.status, 201);

  // A different authenticated administrator cannot commit an approval
  // whose signed digest names another requester.
  const mismatchedCommit = await commit(
    env, pending.body.approved_command, pending.body.approval_token, approvalId, operator,
  );
  assert.equal(mismatchedCommit?.status, 403);
  assert.equal(events.length, 0);

  // The administrator whose authenticated Access identity matches the
  // approved requester can commit; the ledger records that verified subject.
  const authenticatedRequester = { ...operator, actor: declaredRequester };
  const matchedCommit = await commit(
    env, pending.body.approved_command, pending.body.approval_token, approvalId, authenticatedRequester,
  );
  assert.equal(matchedCommit?.status, 201);
  const expectedActorDigest = Buffer.from(
    await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(declaredRequester)),
  ).toString("hex");
  assert.equal(events.length, 1);
  assert.equal(events[0].actor.actor_id, "access:" + expectedActorDigest);
  assert.notEqual(events[0].actor.actor_id, events[0].approval.approver_id);
});
