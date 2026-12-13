import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  issueDurableDecisionCertificate,
  DurableDecisionCertificateError,
} from "../src/provenance/durable-decision-certificate.ts";
import type { Env, Identity } from "../src/types.ts";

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
    batch: async (_statements: unknown[]) => {
      batchCalls += 1;
      if (options.failBatch) throw new Error("D1 batch failed");
      if (options.failBatchResultAt === batchCalls) {
        return [{ success: false }, { success: true }];
      }
      return [{ success: true }, { success: true }];
    },
  };
  return { DB, calls };
}

function baseEnv(overrides: Record<string, unknown> = {}) {
  const { DB } = database();
  const archivedObjects = new Map<string, string>();
  return {
    DB,
    DECISION_CERTIFICATE_SIGNER: signer(),
    DECISION_CERTIFICATE_ARCHIVE: {
      get: async (key: string) => {
        const value = archivedObjects.get(key);
        return value === undefined
          ? null
          : { arrayBuffer: async () => new TextEncoder().encode(value).buffer };
      },
      put: async (key: string, value: string) => {
        archivedObjects.set(key, value);
        return { key };
      },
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


function idempotencyDatabase() {
  const state: { issuance: Record<string, any> | null; outbox: Record<string, any> | null } = {
    issuance: null,
    outbox: null,
  };
  const DB = {
    prepare(sql: string) {
      return {
        sql,
        bind(...values: unknown[]) {
          return {
            sql,
            values,
            run: async () => ({ success: true }),
            first: async () => {
              if (sql.includes("FROM decision_certificate_issuance")) {
                const [tenant, replayKey] = values as string[];
                return state.issuance?.tenant === tenant && state.issuance?.replay_key === replayKey
                  ? state.issuance
                  : null;
              }
              if (sql.includes("FROM decision_certificate_outbox")) {
                const [tenant, decisionId] = values as string[];
                return state.outbox?.tenant === tenant && state.outbox?.decision_id === decisionId
                  ? { object_key: state.outbox.object_key }
                  : null;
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
        if (statement.sql.includes("INSERT INTO decision_certificate_issuance")) {
          const [decision_id, tenant, replay_key, request_digest, certificate_digest, payload, created_at, updated_at] = statement.values;
          if (state.issuance) return [{ success: false }, { success: false }];
          state.issuance = {
            decision_id, tenant, replay_key, request_digest, certificate_digest, payload,
            status: "ARCHIVE_PENDING", created_at, updated_at,
          };
        } else if (statement.sql.includes("INSERT INTO decision_certificate_outbox")) {
          const [outbox_id, decision_id, tenant, object_key, certificate_digest, _status, _attempts, created_at, updated_at] = statement.values;
          state.outbox = {
            outbox_id, decision_id, tenant, object_key, certificate_digest,
            status: "PENDING", attempts: 0, created_at, updated_at,
          };
        } else if (statement.sql.includes("UPDATE decision_certificate_issuance")) {
          if (state.issuance) state.issuance.status = "ISSUED";
        } else if (statement.sql.includes("UPDATE decision_certificate_outbox")) {
          if (state.outbox) state.outbox.status = "DELIVERED";
        }
      }
      return statements.map(() => ({ success: true }));
    },
  };
  return { DB, state };
}

function countedSigner(counter: { calls: number }): Fetcher {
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


test("DC-1 idempotent retry returns the original certificate without signing again", async () => {
  const { DB } = idempotencyDatabase();
  const counter = { calls: 0 };
  const env = baseEnv({ DB, DECISION_CERTIFICATE_SIGNER: countedSigner(counter) });
  const first = await issueDurableDecisionCertificate(env, identity, input);
  const retry = await issueDurableDecisionCertificate(env, identity, input);
  assert.equal(retry.decision_id, first.decision_id);
  assert.equal(retry.signature, first.signature);
  assert.equal(counter.calls, 1);
});

test("DC-1 rejects reuse of an idempotency replay key with a different request digest", async () => {
  const { DB } = idempotencyDatabase();
  const counter = { calls: 0 };
  const env = baseEnv({ DB, DECISION_CERTIFICATE_SIGNER: countedSigner(counter) });
  await issueDurableDecisionCertificate(env, identity, input);
  await assert.rejects(
    issueDurableDecisionCertificate(env, identity, { ...input, human_approver: "different-approver" }),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "IDEMPOTENCY_CONFLICT",
  );
  assert.equal(counter.calls, 1);
});

test("DC-1 retry recovers ARCHIVE_PENDING issuance without creating a second certificate", async () => {
  const { DB } = idempotencyDatabase();
  const counter = { calls: 0 };
  const firstEnv = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: countedSigner(counter),
    DECISION_CERTIFICATE_ARCHIVE: { get: async () => { throw new Error("synthetic archive outage"); } },
  });
  await assert.rejects(
    issueDurableDecisionCertificate(firstEnv, identity, input),
    (error: unknown) => error instanceof DurableDecisionCertificateError && error.code === "ARCHIVE_UNAVAILABLE",
  );

  let archived = "";
  const retryEnv = baseEnv({
    DB,
    DECISION_CERTIFICATE_SIGNER: countedSigner(counter),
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
  const recovered = await issueDurableDecisionCertificate(retryEnv, identity, input);
  assert.equal(recovered.crypto_profile, "DC-1");
  assert.equal(counter.calls, 1);
  assert.ok(archived.includes(recovered.decision_id));
});
