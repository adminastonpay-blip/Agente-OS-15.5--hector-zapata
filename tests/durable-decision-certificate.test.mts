import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  issueDurableDecisionCertificate,
  getDurableDecisionPackage,
  DurableDecisionCertificateError,
  quarantineSigningReservation,
} from "../src/provenance/durable-decision-certificate.ts";
import type { Env, Identity } from "../src/types.ts";
import { canonicalJson, hashObject, sha256Hex } from "../src/provenance/hash.ts";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const identity: Identity = {
  actor: "d3-test-operator",
  method: "apikey",
  tenant: "tenant-d3",
  roles: ["operator"],
  clearance: "internal",
};

const testKeys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", testKeys.publicKey));
const publicKeyB64Url = btoa(String.fromCharCode(...publicRaw)).replace(/=/g, "").replace(/[+]/g, "-").replace(/[/]/g, "_");

function signer(identity: { issuer_id?: string; key_id?: string } = {}): Fetcher {
  return {
    fetch: async (request: Request) => {
      const body = await request.json() as { payload_b64: string };
      const payload = Uint8Array.from(atob(body.payload_b64), (char) => char.charCodeAt(0));
      const signed = await crypto.subtle.sign({ name: "Ed25519" }, testKeys.privateKey, payload);
      const signature = btoa(String.fromCharCode(...new Uint8Array(signed)));
      return new Response(JSON.stringify({
        issuer_id: identity.issuer_id ?? "aston.issuer.test",
        key_id: identity.key_id ?? "key-dc1-test-01",
        algorithm: "Ed25519",
        signature_b64: signature,
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  } as unknown as Fetcher;
}

function database(options: {
  failSchema?: boolean;
  failSchemaResult?: boolean;
  failBatch?: boolean;
  failBatchResultAt?: number;
  zeroBatchChangesAt?: number;
} = {}) {
  const calls: string[] = [];
  let batchCalls = 0;
  const DB = {
    prepare(sql: string) {
      calls.push(sql);
      return {
        bind: (..._values: unknown[]) => ({
          run: async () => {
            if (options.failSchema && sql.startsWith("CREATE TABLE")) throw new Error("D1 unavailable");
            if (options.failSchemaResult && sql.startsWith("CREATE TABLE")) return { success: false };
            return { success: true };
          },
          first: async () => null,
        }),
        run: async () => {
          if (options.failSchema && sql.startsWith("CREATE TABLE")) throw new Error("D1 unavailable");
          if (options.failSchemaResult && sql.startsWith("CREATE TABLE")) return { success: false };
          return { success: true };
        },
        first: async () => null,
      };
    },
    batch: async (statements: unknown[]) => {
      batchCalls += 1;
      if (options.failBatch) throw new Error("D1 batch failed");
      const results = statements.map(() => ({ success: true, meta: { changes: 1 } }));
      if (options.failBatchResultAt === batchCalls && results.length) {
        results[0] = { success: false, meta: { changes: 0 } };
      }
      if (options.zeroBatchChangesAt === batchCalls && results.length) {
        results[0] = { success: true, meta: { changes: 0 } };
      }
      return results;
    },
  };
  return { DB, calls };
}

function baseEnv(overrides: Record<string, unknown> = {}) {
  const { DB } = database();
  return {
    DB,
    DECISION_CERTIFICATE_SIGNER: signer(),
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async () => null,
      put: async () => ({ key: "archive-object" }),
    },
    DECISION_CERTIFICATE_ISSUER_ID: "aston.issuer.test",
    DECISION_CERTIFICATE_KEY_ID: "key-dc1-test-01",
    DECISION_CERTIFICATE_SIGNER_PUBLIC_KEY_B64URL: publicKeyB64Url,
    CHAT_MODEL: "test-model",
    ...overrides,
  } as unknown as Env;
}

const input = {
  question: "May the isolated D3 test issue a certificate?",
  outcome: "allow",
  evidence: [{ test: "synthetic" }],
  policy_version: "policy-d3",
  ontology_version: "ontology-d3",
  model: "test-model",
};

test("DC-1 refuses issuance when the KMS/HSM signer binding is absent", async () => {
  const env = baseEnv({ DECISION_CERTIFICATE_SIGNER: undefined });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "SIGNER_UNAVAILABLE",
  );
});

test("DC-1 refuses to sign without an out-of-band pinned public key", async () => {
  const env = baseEnv({ DECISION_CERTIFICATE_SIGNER_PUBLIC_KEY_B64URL: undefined });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "SIGNER_UNAVAILABLE",
  );
});

test("DC-1 refuses a signer response with a different issuer/key identity", async () => {
  const env = baseEnv({
    DECISION_CERTIFICATE_SIGNER: signer({ issuer_id: "attacker.issuer" }),
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "SIGNER_RESPONSE_INVALID",
  );
});

test("DC-1 denies issuance when D1 schema/persistence is unavailable", async () => {
  const { DB } = database({ failSchema: true });
  const env = baseEnv({ DB });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});

test("DC-1 denies issuance when D1 schema write resolves with success=false", async () => {
  const { DB } = database({ failSchemaResult: true });
  const env = baseEnv({ DB });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});

test("DC-1 denies issuance when the atomic D1 certificate/outbox batch fails", async () => {
  const { DB } = database({ failBatch: true });
  const env = baseEnv({ DB });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});

test("DC-1 denies issuance when the D1 insert batch resolves with a failed result", async () => {
  const { DB } = database({ failBatchResultAt: 1 });
  const env = baseEnv({ DB });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});

test("DC-1 denies issuance when the D1 finalization batch resolves with a failed result", async () => {
  const { DB } = database({ failBatchResultAt: 2 });
  const env = baseEnv({ DB });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});

test("DC-1 does not release a certificate when R2 archival fails after D1 commit", async () => {
  const { DB } = database();
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_ARCHIVE: { get: async () => { throw new Error("R2 unavailable"); } },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "ARCHIVE_UNAVAILABLE",
  );
});

test("DC-1 quarantines an existing R2 object whose bytes do not match the certificate digest", async () => {
  const { DB } = database();
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async () => ({ arrayBuffer: async () => new TextEncoder().encode("tampered").buffer }),
      put: async () => ({ key: "unused" }),
    },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "ARCHIVE_INTEGRITY_MISMATCH",
  );
});

test("DC-1 returns a certificate only after R2 archive and D1 finalization", async () => {
  const { DB } = database();
  let archived = "";
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async () => archived ? { arrayBuffer: async () => new TextEncoder().encode(archived).buffer } : null,
      put: async (_key: string, value: string) => { archived = value; return { key: _key }; },
    },
  });
  const certificate = await issueDurableDecisionCertificate(env, identity, input);
  assert.equal(certificate.crypto_profile, "DC-1");
  assert.equal(certificate.sig_alg, "Ed25519");
  assert.equal(certificate.issuer_id, "aston.issuer.test");
  assert.equal(certificate.key_id, "key-dc1-test-01");
  assert.equal(certificate.signature.length, 88);
  assert.ok(archived.includes(certificate.decision_id));
});


test("DC-1 rejects reuse of an explicit idempotency key for different decision content", async () => {
  let signerCalls = 0;
  const idempotencyKey = "request-2026-0001";
  const evidenceHashes = await Promise.all((input.evidence ?? []).map((evidence) => hashObject(evidence)));
  const contextHash = await hashObject({});
  const expectedReplayKey = await sha256Hex(canonicalJson({
    tenant: identity.tenant || "default",
    actor: identity.actor,
    idempotency_key: idempotencyKey,
  }));
  const originalRequestDigest = await hashObject({
    tenant: identity.tenant || "default",
    actor: identity.actor,
    question: String(input.question).slice(0, 2000),
    outcome: String(input.outcome).slice(0, 2000),
    evidence_hashes: evidenceHashes,
    policy_version: input.policy_version || "policy-v1",
    ontology_version: input.ontology_version || "onto-v1",
    model: input.model || "unknown",
    agent_id: null,
    human_approver: null,
    constitution_id: null,
    context_hash: contextHash,
  });
  const existing = {
    decision_id: "dec_existing",
    request_digest: originalRequestDigest,
    certificate_digest: "certificate-digest",
    payload: "{}",
    status: "ISSUED",
  };
  const DB = {
    prepare(sql: string) {
      return {
        run: async () => ({ success: true }),
        bind: (...values: unknown[]) => ({
          run: async () => ({ success: true }),
          first: async () => (
            sql.includes("FROM decision_certificate_issuance") &&
            values[0] === identity.tenant &&
            values[1] === expectedReplayKey
          ) ? existing : null,
        }),
      };
    },
    batch: async () => [{ success: true, meta: { changes: 1 } }, { success: true, meta: { changes: 1 } }],
  };
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: {
      fetch: async () => {
        signerCalls += 1;
        throw new Error("signer must not be called for an idempotency conflict");
      },
    },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, {
      ...input,
      question: "Changed content under the same request key",
      idempotency_key: idempotencyKey,
    }),
    (error: unknown) =>
      error instanceof DurableDecisionCertificateError &&
      error.code === "IDEMPOTENCY_CONFLICT",
  );
  assert.equal(signerCalls, 0);
});

test("DC-1 rejects malformed explicit idempotency keys before signing", async () => {
  let signerCalls = 0;
  const env = baseEnv({
    DECISION_CERTIFICATE_SIGNER: {
      fetch: async () => {
        signerCalls += 1;
        throw new Error("signer must not be called");
      },
    },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, {
      ...input,
      idempotency_key: "invalid key with spaces",
    }),
    (error: unknown) =>
      error instanceof DurableDecisionCertificateError &&
      error.code === "INVALID_IDEMPOTENCY_KEY",
  );
  assert.equal(signerCalls, 0);
});


test("DC-1 commits the Provenance package with issuance and outbox, then finalizes all three", async () => {
  const calls: string[] = [];
  const batches: number[] = [];
  let archived = "";
  const DB = {
    prepare(sql: string) {
      calls.push(sql);
      return {
        run: async () => ({ success: true }),
        bind: (..._values: unknown[]) => ({
          run: async () => ({ success: true }),
          first: async () => null,
        }),
        first: async () => null,
      };
    },
    batch: async (statements: unknown[]) => {
      batches.push(statements.length);
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async () => archived
        ? { arrayBuffer: async () => new TextEncoder().encode(archived).buffer }
        : null,
      put: async (_key: string, value: string) => {
        archived = value;
        return { key: _key };
      },
    },
  });
  const packageInput = {
    package_id: "pkg_dc1_atomic_test",
    package_hash: "package-hash-test",
    payload: {
      package_id: "pkg_dc1_atomic_test",
      tenant: identity.tenant,
      question: input.question,
      outcome: input.outcome,
      package_hash: "package-hash-test",
    },
    created_at: 100,
  };
  const certificate = await issueDurableDecisionCertificate(env, identity, {
    ...input,
    idempotency_key: "atomic-package-test-01",
    package: packageInput,
  });
  assert.equal(certificate.crypto_profile, "DC-1");
  assert.deepEqual(batches, [4, 4]);
  assert.ok(calls.some((sql) => sql.includes("CREATE TABLE IF NOT EXISTS durable_decision_packages")));
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO durable_decision_packages")));
  assert.ok(calls.some((sql) => sql.includes("UPDATE durable_decision_packages SET status = 'ISSUED'")));
  assert.ok(archived.includes(certificate.decision_id));
});

test("durable Provenance package retrieval exposes only finalized ISSUED rows", async () => {
  let query = "";
  let values: unknown[] = [];
  const expected = { package_id: "pkg_ready", durable_certificate: true };
  const DB = {
    prepare(sql: string) {
      query = sql;
      return {
        bind(...args: unknown[]) {
          values = args;
          return { first: async () => ({ payload: JSON.stringify(expected) }) };
        },
      };
    },
  };
  const result = await getDurableDecisionPackage({ DB } as unknown as Env, "tenant-d3", "pkg_ready");
  assert.match(query, /status = 'ISSUED'/);
  assert.deepEqual(values, ["tenant-d3", "pkg_ready"]);
  assert.deepEqual(result, expected);
});


test("DC-1 reserves the idempotency key before signing and blocks a retry after an ambiguous signer failure", async () => {
  let reservation: { request_digest: string; decision_id: string; status: string } | null = null;
  let signerCalls = 0;
  const order: string[] = [];
  const DB = {
    prepare(sql: string) {
      return {
        run: async () => {
          if (sql.startsWith("CREATE TABLE")) return { success: true };
          if (sql.includes("INSERT INTO decision_certificate_reservations")) {
            order.push("reservation");
            reservation = {
              request_digest: String(([] as unknown[])[0] ?? ""),
              decision_id: "dec_reserved",
              status: "SIGNING",
            };
            return { success: true };
          }
          return { success: true };
        },
        bind: (...values: unknown[]) => ({
          run: async () => {
            if (sql.startsWith("CREATE TABLE")) return { success: true };
            if (sql.includes("INSERT INTO decision_certificate_reservations")) {
              order.push("reservation");
              reservation = {
                request_digest: String(values[3]),
                decision_id: String(values[4]),
                status: "SIGNING",
              };
              return { success: true };
            }
            return { success: true };
          },
          first: async () => {
            if (sql.includes("FROM decision_certificate_issuance")) return null;
            if (sql.includes("FROM decision_certificate_reservations")) return reservation;
            return null;
          },
        }),
        first: async () => null,
      };
    },
    batch: async (statements: unknown[]) => statements.map(() => ({ success: true, meta: { changes: 1 } })),
  };
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: {
      fetch: async () => {
        signerCalls += 1;
        order.push("signer");
        throw new Error("simulated lost signer response");
      },
    },
  });
  const request = { ...input, idempotency_key: "ambiguous-sign-request-01" };
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, request),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "SIGNER_UNAVAILABLE",
  );
  assert.deepEqual(order, ["reservation", "signer"]);
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, request),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "ISSUANCE_NOT_COMPLETE",
  );
  assert.equal(signerCalls, 1);
});


test("DC-1 refuses to finalize when D1 reports success but a guarded row update changed zero rows", async () => {
  const { DB } = database({ zeroBatchChangesAt: 2 });
  let archived = "";
  const env = baseEnv({
    DB,
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async () => archived ? { arrayBuffer: async () => new TextEncoder().encode(archived).buffer } : null,
      put: async (_key: string, value: string) => { archived = value; return { key: _key }; },
    },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, { ...input, idempotency_key: "zero-row-finalize-test" }),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_PERSISTENCE_FAILED",
  );
});


// Current-main idempotency/recovery coverage. This fake models the reservation
// state introduced by PROD-008 before signing, plus the issuance/outbox batches.
function reservationLifecycleDatabase() {
  const state: {
    reservation: Record<string, any> | null;
    issuance: Record<string, any> | null;
    outbox: Record<string, any> | null;
  } = { reservation: null, issuance: null, outbox: null };

  const DB = {
    prepare(sql: string) {
      return {
        run: async () => ({ success: true }),
        bind(...values: unknown[]) {
          return {
            sql,
            values,
            run: async () => {
              if (sql.includes("INSERT INTO decision_certificate_reservations")) {
                const [reservation_id, tenant, replay_key, request_digest, decision_id, created_at, updated_at] = values;
                if (state.reservation) return { success: false };
                state.reservation = {
                  reservation_id, tenant, replay_key, request_digest, decision_id,
                  status: "SIGNING", created_at, updated_at,
                };
              }
              return { success: true };
            },
            first: async () => {
              if (sql.includes("FROM decision_certificate_issuance")) {
                const [tenant, replayKey] = values as string[];
                return state.issuance?.tenant === tenant && state.issuance?.replay_key === replayKey
                  ? state.issuance : null;
              }
              if (sql.includes("FROM decision_certificate_reservations")) {
                const [tenant, replayKey] = values as string[];
                return state.reservation?.tenant === tenant && state.reservation?.replay_key === replayKey
                  ? state.reservation : null;
              }
              if (sql.includes("FROM decision_certificate_outbox")) {
                const [tenant, decisionId] = values as string[];
                return state.outbox?.tenant === tenant && state.outbox?.decision_id === decisionId
                  ? { object_key: state.outbox.object_key } : null;
              }
              return null;
            },
          };
        },
        run: async () => ({ success: true }),
        first: async () => null,
      };
    },
    batch: async (statements: Array<{ sql: string; values: unknown[] }>) => {
      for (const statement of statements) {
        const v = statement.values;
        if (statement.sql.includes("INSERT INTO decision_certificate_issuance")) {
          const [decision_id, tenant, replay_key, request_digest, certificate_digest, payload, created_at, updated_at] = v;
          state.issuance = {
            decision_id, tenant, replay_key, request_digest, certificate_digest, payload,
            status: "ARCHIVE_PENDING", created_at, updated_at,
          };
        } else if (statement.sql.includes("INSERT INTO decision_certificate_outbox")) {
          const [outbox_id, decision_id, tenant, object_key, certificate_digest, _status, _attempts, created_at, updated_at] = v;
          state.outbox = {
            outbox_id, decision_id, tenant, object_key, certificate_digest,
            status: "PENDING", attempts: 0, created_at, updated_at,
          };
        } else if (statement.sql.includes("UPDATE decision_certificate_reservations")) {
          if (state.reservation) state.reservation.status = statement.sql.includes("SET status = 'ISSUED'") ? "ISSUED" : "ARCHIVE_PENDING";
        } else if (statement.sql.includes("UPDATE decision_certificate_issuance")) {
          if (state.issuance) state.issuance.status = "ISSUED";
        } else if (statement.sql.includes("UPDATE decision_certificate_outbox")) {
          if (state.outbox) state.outbox.status = "DELIVERED";
        }
      }
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    },
  };
  return { DB, state };
}

function lifecycleArchive() {
  const objects = new Map<string, string>();
  return {
    get: async (key: string) => {
      const value = objects.get(key);
      return value === undefined
        ? null
        : { arrayBuffer: async () => new TextEncoder().encode(value).buffer };
    },
    put: async (key: string, value: string) => {
      objects.set(key, value);
      return { key };
    },
  };
}

function countedLifecycleSigner(counter: { calls: number }): Fetcher {
  return {
    fetch: async (request: Request) => {
      counter.calls += 1;
      const body = await request.json() as { payload_b64: string };
      const payload = Uint8Array.from(atob(body.payload_b64), (char) => char.charCodeAt(0));
      const signed = await crypto.subtle.sign({ name: "Ed25519" }, testKeys.privateKey, payload);
      const signature = btoa(String.fromCharCode(...new Uint8Array(signed)));
      return new Response(JSON.stringify({
        issuer_id: "aston.issuer.test",
        key_id: "key-dc1-test-01",
        algorithm: "Ed25519",
        signature_b64: signature,
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  } as unknown as Fetcher;
}

test("DC-1 retry returns the persisted ISSUED certificate without invoking signer again", async () => {
  const { DB } = reservationLifecycleDatabase();
  const counter = { calls: 0 };
  const env = baseEnv({ DB, DECISION_CERTIFICATE_SIGNER: countedLifecycleSigner(counter), DECISION_CERTIFICATE_ARCHIVE: lifecycleArchive() });
  const request = { ...input, idempotency_key: "lifecycle-retry-issued-01" };
  const first = await issueDurableDecisionCertificate(env, identity, request);
  const retry = await issueDurableDecisionCertificate(env, identity, request);
  assert.equal(retry.decision_id, first.decision_id);
  assert.equal(retry.signature, first.signature);
  assert.equal(counter.calls, 1);
});

test("DC-1 rejects changed content under the same replay identity before signing again", async () => {
  const { DB } = reservationLifecycleDatabase();
  const counter = { calls: 0 };
  const env = baseEnv({ DB, DECISION_CERTIFICATE_SIGNER: countedLifecycleSigner(counter), DECISION_CERTIFICATE_ARCHIVE: lifecycleArchive() });
  const request = { ...input, idempotency_key: "lifecycle-conflict-01" };
  await issueDurableDecisionCertificate(env, identity, request);
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, { ...request, human_approver: "different-approver" }),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "IDEMPOTENCY_CONFLICT",
  );
  assert.equal(counter.calls, 1);
});

test("DC-1 recovers ARCHIVE_PENDING after archive outage without signing a second certificate", async () => {
  const { DB, state } = reservationLifecycleDatabase();
  const counter = { calls: 0 };
  const firstEnv = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: countedLifecycleSigner(counter),
    DECISION_CERTIFICATE_ARCHIVE: { get: async () => { throw new Error("synthetic archive outage"); } },
  });
  const request = { ...input, idempotency_key: "lifecycle-archive-recovery-01" };
  await assert.rejects(
    issueDurableDecisionCertificate(firstEnv, identity, request),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "ARCHIVE_UNAVAILABLE",
  );
  assert.equal(state.issuance?.status, "ARCHIVE_PENDING");
  assert.equal(state.reservation?.status, "ARCHIVE_PENDING");

  const archivedObjects = new Map<string, string>();
  const retryEnv = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: countedLifecycleSigner(counter),
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async (key: string) => {
        const value = archivedObjects.get(key);
        return value === undefined ? null : { arrayBuffer: async () => new TextEncoder().encode(value).buffer };
      },
      put: async (key: string, value: string) => {
        archivedObjects.set(key, value);
        return { key };
      },
    },
  });
  const recovered = await issueDurableDecisionCertificate(retryEnv, identity, request);
  assert.equal(recovered.crypto_profile, "DC-1");
  assert.equal(counter.calls, 1);
  assert.equal(state.issuance?.status, "ISSUED");
  assert.equal(state.reservation?.status, "ISSUED");
  assert.ok([...archivedObjects.values()].some((value) => value.includes(recovered.decision_id)));
});


test("SIGNING quarantine is tenant-scoped, audited, terminal, and idempotent", async () => {
  const state = {
    reservation: { reservation_id: "res-1", tenant: "tenant-d3", decision_id: "dec-ambiguous-1", status: "SIGNING" },
    events: [] as Array<Record<string, unknown>>,
  };
  const DB = {
    prepare(sql: string) {
      return {
        run: async () => ({ success: true }),
        bind(...values: unknown[]) {
          return {
            sql,
            values,
            run: async () => ({ success: true }),
            first: async () => {
              if (sql.includes("SELECT reservation_id, status FROM decision_certificate_reservations")) {
                const [tenant, decisionId] = values;
                return state.reservation.tenant === tenant && state.reservation.decision_id === decisionId
                  ? state.reservation : null;
              }
              if (sql.includes("SELECT status FROM decision_certificate_reservations")) {
                const [tenant, decisionId] = values;
                return state.reservation.tenant === tenant && state.reservation.decision_id === decisionId
                  ? { status: state.reservation.status } : null;
              }
              return null;
            },
          };
        },
      };
    },
    batch: async (statements: Array<{sql: string; values: unknown[]}>) => {
      const update = statements[0];
      const insert = statements[1];
      let changed = 0;
      if (state.reservation.tenant === update.values[1] &&
          state.reservation.decision_id === update.values[2] &&
          state.reservation.status === "SIGNING") {
        state.reservation.status = "QUARANTINED";
        changed = 1;
      }
      let eventChanged = 0;
      if (state.reservation.status === "QUARANTINED" && state.events.length === 0) {
        state.events.push({
          event_id: insert.values[0], actor: insert.values[1], reason: insert.values[2],
          tenant: insert.values[4], decision_id: insert.values[5],
        });
        eventChanged = 1;
      }
      return [
        { success: true, meta: { changes: changed } },
        { success: true, meta: { changes: eventChanged } },
      ];
    },
  };
  const env = { DB } as unknown as Env;
  const first = await quarantineSigningReservation(env, "tenant-d3", "dec-ambiguous-1", "operator-1", "Signer outcome cannot be independently established");
  const second = await quarantineSigningReservation(env, "tenant-d3", "dec-ambiguous-1", "operator-1", "repeat request");
  assert.deepEqual(first, { decision_id: "dec-ambiguous-1", status: "QUARANTINED" });
  assert.deepEqual(second, first);
  assert.equal(state.reservation.status, "QUARANTINED");
  assert.equal(state.events.length, 1);
  assert.equal(state.events[0].actor, "operator-1");
});

test("SIGNING quarantine cannot affect a different tenant reservation", async () => {
  const DB = {
    prepare(_sql: string) {
      return { run: async () => ({ success: true }), bind(..._values: unknown[]) { return { run: async () => ({ success: true }), first: async () => null }; } };
    },
    batch: async (_statements: unknown[]) => [],
  };
  await assert.rejects(
    quarantineSigningReservation({ DB } as unknown as Env, "tenant-other", "dec-ambiguous-1", "operator-2", "review"),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "D1_UNAVAILABLE",
  );
});
