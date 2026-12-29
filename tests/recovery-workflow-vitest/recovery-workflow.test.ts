import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { env, introspectWorkflowInstance } from "cloudflare:test";
import { readRecoveryJournalD1 } from "../../src/core/recovery-journal-d1";

const db = env.RECOVERY_JOURNAL_DB;
const workflow = env.RECOVERY_WORKFLOW;
const activeIntrospectors: Array<{ dispose(): Promise<void> }> = [];

const CREATE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS recovery_workflow_journal (
    workflow_instance_id TEXT PRIMARY KEY NOT NULL,
    tenant_id TEXT NOT NULL,
    mission_id TEXT NOT NULL,
    payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 64),
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recovery_workflow_journal_tenant_created
    ON recovery_workflow_journal (tenant_id, created_at DESC)`,
];

const mission = (id: string) => ({
  id,
  origin: "https://recovery-origin.invalid",
  pool_id: "pool-local-test",
  error_code: 503,
  severity: "high" as const,
  created_at: Date.parse("2026-12-29T00:00:00.000Z"),
  created_by: "untrusted-test-creator",
  mission_token: "test-only-token-never-persist",
});

async function configureWorkflow(instanceId: string, approval: boolean | "timeout" = true) {
  const instance = await introspectWorkflowInstance(workflow, instanceId);
  activeIntrospectors.push(instance);
  await instance.modify(async (m) => {
    await m.disableRetryDelays();
    await m.mockStepResult(
      { name: "verify-and-consume-mission-token" },
      { tenantId: "tenant-local-a", sub: "agent-local-a" },
    );
    await m.mockStepResult(
      { name: "edge-diagnose" },
      { reachable: false, status: 503, latency_ms: 12, blocked: "test-fixture" },
    );
    await m.mockStepResult(
      { name: "reason-hypothesis" },
      { text: "local diagnostic only", confidence: 0.91, action: "none" },
    );
    if (approval === "timeout") {
      await m.forceEventTimeout({ name: "await-operator-approval" });
    } else {
      await m.mockEvent({
        type: "recovery.approved",
        payload: { approved: approval, operator: "operator-local-test" },
      });
    }
  });
  return instance;
}

beforeEach(async () => {
  for (const statement of CREATE_SCHEMA) {
    await db.prepare(statement).run();
  }
});

afterEach(async () => {
  await Promise.all(activeIntrospectors.splice(0).map((instance) => instance.dispose()));
});

describe("RecoveryWorkflow — local workerd + isolated D1 only", () => {
  it("executes the real Workflow and persists the real journal step", async () => {
    const instanceId = "vitest-recovery-approved-001";
    const instance = await configureWorkflow(instanceId, true);

    await workflow.create({ id: instanceId, params: mission("mission-local-001") });
    await instance.waitForStatus("complete");

    expect(await instance.getOutput()).toEqual({
      remediation_status: "manual_action_required_automation_disabled",
      journaled: true,
    });

    const rows = await db.prepare(
      "SELECT workflow_instance_id, tenant_id, mission_id, payload_digest, payload_json FROM recovery_workflow_journal WHERE workflow_instance_id = ?",
    ).bind(instanceId).all();

    expect(rows.results).toHaveLength(1);
    const row = rows.results[0] as Record<string, string>;
    expect(row.tenant_id).toBe("tenant-local-a");
    expect(row.mission_id).toBe("mission-local-001");
    expect(row.payload_digest).toMatch(/^[a-f0-9]{64}$/);
    const payload = JSON.parse(row.payload_json);
    expect(payload.tenant).toBe("tenant-local-a");
    expect(payload.mission.mission_token).toBeUndefined();
    expect(payload.remediation.status).toBe("manual_action_required_automation_disabled");

    // Verify the production reader enforces tenant scoping and payload integrity.
    const ownRecord = await readRecoveryJournalD1(db, instanceId, "tenant-local-a");
    expect(ownRecord?.mission_id).toBe("mission-local-001");
    expect(await readRecoveryJournalD1(db, instanceId, "tenant-local-b")).toBeNull();

    await db.prepare(
      "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ?",
    ).bind('{"tampered":true}', instanceId).run();
    await expect(readRecoveryJournalD1(db, instanceId, "tenant-local-a"))
      .rejects.toThrow("recovery_journal_payload_digest_mismatch");
  });

  it("fails closed when the real D1 journal write cannot persist", async () => {
    await db.exec("DROP TABLE recovery_workflow_journal");
    const instanceId = "vitest-recovery-d1-failure-001";
    const instance = await configureWorkflow(instanceId, true);

    await workflow.create({ id: instanceId, params: mission("mission-local-failure") });
    await instance.waitForStatus("errored");

    const error = await instance.getError();
    expect(error.message).toMatch(/recovery_workflow_journal|no such table/i);
    expect(error.message).not.toMatch(/r2-compatibility-fallback/);
  });

  it("records approval timeout as not_approved and never authorizes remediation", async () => {
    const instanceId = "vitest-recovery-timeout-001";
    const instance = await configureWorkflow(instanceId, "timeout");

    await workflow.create({ id: instanceId, params: mission("mission-local-timeout") });
    await instance.waitForStatus("complete");

    expect(await instance.getOutput()).toEqual({
      remediation_status: "not_approved",
      journaled: true,
    });

    const row = await db.prepare(
      "SELECT payload_json FROM recovery_workflow_journal WHERE workflow_instance_id = ?",
    ).bind(instanceId).first<{ payload_json: string }>();

    expect(row).not.toBeNull();
    const payload = JSON.parse(row!.payload_json);
    expect(payload.approval).toEqual({
      approved: false,
      operator: "timeout-escalation",
    });
    expect(payload.remediation.status).toBe("not_approved");
  });
});
