import { afterEach, describe, expect, it } from "vitest";
import { env, introspectWorkflowInstance } from "cloudflare:test";
import {
  persistRecoveryJournalD1,
  readRecoveryJournalD1,
} from "../../src/core/recovery-journal-d1";

const db = env.RECOVERY_JOURNAL_DB;
const workflow = env.RECOVERY_WORKFLOW;
const testBindings = env as unknown as Record<string, string>;
const phase = testBindings.ASTON_STAGING_SMOKE_PHASE ?? "write";
const workflowId = testBindings.ASTON_STAGING_SMOKE_ID;
const activeIntrospectors: Array<{ dispose(): Promise<void> }> = [];

if (!workflowId || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(workflowId)) {
  throw new Error("ASTON_STAGING_SMOKE_ID must be a valid unique workflow ID");
}
if (phase !== "write" && phase !== "verify") {
  throw new Error("ASTON_STAGING_SMOKE_PHASE must be write or verify");
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return hex(digest);
}

const mission = {
  id: `mission-${workflowId}`,
  origin: "https://recovery-origin.invalid",
  pool_id: "pool-staging-smoke",
  error_code: 503,
  severity: "high" as const,
  created_at: Date.parse("2026-12-29T00:00:00.000Z"),
  created_by: "staging-smoke",
  mission_token: "synthetic-test-token-never-persisted",
};

async function configureWorkflow() {
  const instance = await introspectWorkflowInstance(workflow, workflowId);
  activeIntrospectors.push(instance);
  await instance.modify(async (m) => {
    await m.disableRetryDelays();
    await m.mockStepResult(
      { name: "verify-and-consume-mission-token" },
      { tenantId: "tenant-a-resilience", sub: "staging-smoke-agent" },
    );
    await m.mockStepResult(
      { name: "edge-diagnose" },
      { reachable: false, status: 503, latency_ms: 7, blocked: "staging-fixture" },
    );
    await m.mockStepResult(
      { name: "reason-hypothesis" },
      { text: "staging diagnostic only", confidence: 0.9, action: "none" },
    );
    await m.mockEvent({
      type: "recovery.approved",
      payload: { approved: true, operator: "staging-smoke-operator" },
    });
  });
  return instance;
}

afterEach(async () => {
  await Promise.all(activeIntrospectors.splice(0).map((instance) => instance.dispose()));
});

describe("RecoveryWorkflow — local workerd + dedicated remote staging D1", () => {
  it(phase === "write"
    ? "executes the real Workflow and persists the journal to staging D1"
    : "recovers the journal in a fresh Vitest/workerd process and verifies integrity", async () => {
    if (phase === "write") {
      const instance = await configureWorkflow();
      await workflow.create({ id: workflowId, params: mission });
      await instance.waitForStatus("complete");
      expect(await instance.getOutput()).toEqual({
        remediation_status: "manual_action_required_automation_disabled",
        journaled: true,
      });
    }

    // The verify phase runs in a separate Vitest invocation and new workerd runtime.
    const row = await readRecoveryJournalD1(db, workflowId, "tenant-a-resilience");
    expect(row).not.toBeNull();
    expect(row!.mission_id).toBe(mission.id);
    expect(row!.payload_digest).toBe(await sha256(row!.payload_json));

    const payload = JSON.parse(row!.payload_json);
    expect(payload.tenant).toBe("tenant-a-resilience");
    expect(payload.mission.mission_token).toBeUndefined();
    expect(payload.remediation.status).toBe("manual_action_required_automation_disabled");
    expect(await readRecoveryJournalD1(db, workflowId, "tenant-b-resilience")).toBeNull();

    // Repeating the exact journal write is idempotent across process restarts.
    const repeated = await persistRecoveryJournalD1(db, {
      workflow_instance_id: workflowId,
      tenant_id: "tenant-a-resilience",
      mission_id: mission.id,
      created_at: new Date(mission.created_at).toISOString(),
      payload,
    });
    expect(repeated.payload_digest).toBe(row!.payload_digest);

    await expect(
      persistRecoveryJournalD1(db, {
        workflow_instance_id: workflowId,
        tenant_id: "tenant-a-resilience",
        mission_id: mission.id,
        created_at: new Date(mission.created_at).toISOString(),
        payload: { ...payload, tamper_probe: true },
      }),
    ).rejects.toThrow("recovery_journal_idempotency_conflict");

    if (phase === "verify") {
      await db.prepare(
        "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ?",
      ).bind('{"tenant":"tenant-a-resilience","tampered":true}', workflowId).run();

      await expect(readRecoveryJournalD1(db, workflowId, "tenant-a-resilience"))
        .rejects.toThrow("recovery_journal_payload_digest_mismatch");

      // Restore the original evidence row so the smoke test leaves no corrupted data.
      await db.prepare(
        "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ?",
      ).bind(row!.payload_json, workflowId).run();
      expect(await readRecoveryJournalD1(db, workflowId, "tenant-a-resilience")).not.toBeNull();
    }
  });
});
