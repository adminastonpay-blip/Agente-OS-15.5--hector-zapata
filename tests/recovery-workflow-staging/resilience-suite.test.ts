import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";

import {
  persistRecoveryJournalD1,
  readRecoveryJournalD1,
} from "../../src/core/recovery-journal-d1";
import { sha256Hex } from "../../src/provenance/hash";
import { persistRecoveryJournal } from "../../src/core/recovery-journal-routing";
import {
  ASTON_RESILIENCE_PREFIX as prefix,
  ASTON_RESILIENCE_PHASE as phase,
} from "./resilience-runtime-config";

const db = env.RECOVERY_JOURNAL_DB;
const tenantA = "tenant-a-resilience";
const tenantB = "tenant-b-resilience";

console.log(`RESILIENCE_RUNTIME_CONFIG: prefix=${prefix || "<missing>"}; phase=${phase || "<missing>"}`);
if (!prefix || !/^resilience-test-[0-9]{13}-[a-f0-9]{8}$/.test(prefix)) {
  throw new Error("ASTON_RESILIENCE_PREFIX must be a unique resilience-test timestamp prefix");
}
if (phase !== "interrupt" && phase !== "verify") {
  throw new Error("ASTON_RESILIENCE_PHASE must be interrupt or verify");
}

function record(instance: string, tenant: string, status: string) {
  return {
    workflow_instance_id: `${prefix}-${instance}`,
    tenant_id: tenant,
    mission_id: `${prefix}-mission-${instance}`,
    created_at: "2026-12-29T00:00:00.000Z",
    payload: {
      tenant,
      workflow_instance_id: `${prefix}-${instance}`,
      result: { status },
      trace_id: `${prefix}-trace-${instance}`,
    },
  };
}

async function countPrefix(): Promise<number> {
  const row = await db.prepare(
    "SELECT COUNT(*) AS count FROM recovery_workflow_journal WHERE workflow_instance_id LIKE ?",
  ).bind(`${prefix}-%`).first<{ count: number }>();
  return Number(row?.count ?? 0);
}

describe("ASTON RecoveryWorkflow operational resilience — isolated remote D1", () => {
  it("simulates process interruption after durable commit, then verifies recovery in a fresh runtime", async () => {
    if (phase === "interrupt") {
      const rowsBeforeInterrupt = await countPrefix();
      expect(rowsBeforeInterrupt).toBe(1);
      const interrupted = record("interrupted-commit", tenantA, "committed-before-ack");
      const persisted = await persistRecoveryJournalD1(db, interrupted);
      expect(persisted.workflow_instance_id).toBe(interrupted.workflow_instance_id);
      expect(await countPrefix()).toBe(rowsBeforeInterrupt + 1);
      console.log(`INTERRUPTION_POINT: committed ${interrupted.workflow_instance_id}; controlled interruption before acknowledgement`);
      // Vitest owns the test process and intercepts process.exit(). Represent the
      // interruption as a unique sentinel failure; the runner accepts it only when
      // this exact marker is present, then starts a fresh Vitest process for recovery.
      throw new Error("ASTON_EXPECTED_INTERRUPTION_AFTER_DURABLE_COMMIT");
    }

    const interrupted = record("interrupted-commit", tenantA, "committed-before-ack");
    const recovered = await readRecoveryJournalD1(db, interrupted.workflow_instance_id, tenantA);
    expect(recovered).not.toBeNull();
    expect(recovered!.payload_json).toBe(JSON.stringify({
      result: { status: "committed-before-ack" },
      tenant: tenantA,
      trace_id: `${prefix}-trace-interrupted-commit`,
      workflow_instance_id: interrupted.workflow_instance_id,
    }));
    const digestBeforeRetry = recovered!.payload_digest;
    const beforeRetry = await countPrefix();
    expect(beforeRetry).toBe(2);
    const retried = await persistRecoveryJournalD1(db, interrupted);
    const afterRetry = await countPrefix();
    expect(retried.payload_digest).toBe(digestBeforeRetry);
    expect(afterRetry).toBe(beforeRetry);
    console.log(`PASS interruption/restart: rows before retry=${beforeRetry}, after retry=${afterRetry}, digest unchanged`);

    const idempotent = record("idempotency", tenantA, "original");
    const beforeInsert = await countPrefix();
    await persistRecoveryJournalD1(db, idempotent);
    const afterInsert = await countPrefix();
    await persistRecoveryJournalD1(db, idempotent);
    const afterSamePayload = await countPrefix();
    expect(afterInsert).toBe(beforeInsert + 1);
    expect(afterSamePayload).toBe(afterInsert);
    const conflict = { ...idempotent, payload: { ...idempotent.payload, result: { status: "altered" } } };
    await expect(persistRecoveryJournalD1(db, conflict))
      .rejects.toThrow("recovery_journal_idempotency_conflict");
    const afterConflict = await countPrefix();
    expect(afterConflict).toBe(afterSamePayload);
    const original = await readRecoveryJournalD1(db, idempotent.workflow_instance_id, tenantA);
    expect(JSON.parse(original!.payload_json).result.status).toBe("original");
    console.log(`PASS idempotency/conflict: before=${beforeInsert}, after insert=${afterInsert}, after same payload=${afterSamePayload}, after conflict=${afterConflict}; rejection=recovery_journal_idempotency_conflict`);

    const a = record("tenant-a", tenantA, "private-a");
    const b = record("tenant-b", tenantB, "private-b");
    await persistRecoveryJournalD1(db, a);
    await persistRecoveryJournalD1(db, b);

    expect(await readRecoveryJournalD1(db, a.workflow_instance_id, tenantA)).not.toBeNull();
    expect(await readRecoveryJournalD1(db, b.workflow_instance_id, tenantB)).not.toBeNull();
    expect(await readRecoveryJournalD1(db, b.workflow_instance_id, tenantA)).toBeNull();
    expect(await readRecoveryJournalD1(db, a.workflow_instance_id, tenantB)).toBeNull();

    const listA = await db.prepare(
      "SELECT workflow_instance_id FROM recovery_workflow_journal WHERE tenant_id = ? AND workflow_instance_id LIKE ? ORDER BY workflow_instance_id",
    ).bind(tenantA, `${prefix}-%`).all<{ workflow_instance_id: string }>();
    const listB = await db.prepare(
      "SELECT workflow_instance_id FROM recovery_workflow_journal WHERE tenant_id = ? AND workflow_instance_id LIKE ? ORDER BY workflow_instance_id",
    ).bind(tenantB, `${prefix}-%`).all<{ workflow_instance_id: string }>();
    const idsA = (listA.results ?? []).map((row) => row.workflow_instance_id);
    const idsB = (listB.results ?? []).map((row) => row.workflow_instance_id);
    expect(idsA).toContain(a.workflow_instance_id);
    expect(idsA).not.toContain(b.workflow_instance_id);
    expect(idsB).toContain(b.workflow_instance_id);
    expect(idsB).not.toContain(a.workflow_instance_id);
    console.log("PASS multi-tenant: read/list/recover denied in both directions; foreign reads return null and tenant-scoped lists disclose no foreign IDs");

    const digestRow = await readRecoveryJournalD1(db, a.workflow_instance_id, tenantA);
    expect(digestRow).not.toBeNull();
    expect(digestRow!.payload_digest).toBe(await sha256Hex(digestRow!.payload_json));
    try {
      await db.prepare(
        "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ? AND tenant_id = ?",
      ).bind('{"tenant":"tampered","altered":true}', a.workflow_instance_id, tenantA).run();
      await expect(readRecoveryJournalD1(db, a.workflow_instance_id, tenantA))
        .rejects.toThrow("recovery_journal_payload_digest_mismatch");
    } finally {
      await db.prepare(
        "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ? AND tenant_id = ?",
      ).bind(digestRow!.payload_json, a.workflow_instance_id, tenantA).run();
    }
    expect(await readRecoveryJournalD1(db, a.workflow_instance_id, tenantA)).not.toBeNull();
    console.log("PASS SHA-256: persisted canonical payload digest matches; tampered payload rejected and original row restored");

    let prepareCalls = 0;
    let r2PutCalls = 0;
    const unavailableD1 = {
      prepare() {
        prepareCalls += 1;
        throw new Error("simulated_d1_unavailable");
      },
    } as unknown as D1Database;
    const failingEnv = {
      RECOVERY_JOURNAL_DB: unavailableD1,
      JOURNAL: {
        async put() {
          r2PutCalls += 1;
          return {} as R2Object;
        },
      },
    };
    const failedRecord = record("fail-closed", tenantA, "must-not-persist");
    await expect(persistRecoveryJournal(failingEnv, {
      ...failedRecord,
      compatibility_payload: failedRecord.payload,
    })).rejects.toThrow("simulated_d1_unavailable");
    expect(prepareCalls).toBe(1);
    expect(r2PutCalls).toBe(0);
    // The same routing function used by RecoveryWorkflow receives both bindings:
    // a present-but-failing D1 is authoritative and must not call R2.
    console.log("PASS fail-closed: injected D1 outage propagated; R2 fallback calls=0; no false persisted result");

    const finalCount = await countPrefix();
    expect(finalCount).toBe(5);
    console.log(`RESILIENCE_SUITE_ROWS_BEFORE_CLEANUP=${finalCount}`);
  }, 90_000);
});
