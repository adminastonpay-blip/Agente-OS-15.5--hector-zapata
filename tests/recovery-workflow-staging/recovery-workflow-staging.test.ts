import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import {
  persistRecoveryJournalD1,
  readRecoveryJournalD1,
} from "../../src/core/recovery-journal-d1";

const db = env.RECOVERY_JOURNAL_DB;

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

describe("Recovery Journal — dedicated remote staging D1", () => {
  it("writes once, survives a fresh read, verifies SHA-256, and isolates tenants", async () => {
    const suffix = crypto.randomUUID();
    const workflowId = `staging-smoke-${suffix}`;
    const createdAt = new Date().toISOString();
    const payload = {
      tenant: "tenant-A",
      mission: { id: `mission-${suffix}`, severity: "high" },
      recovery: { status: "manual_action_required_automation_disabled" },
      smoke_test: true,
    };

    const input = {
      workflow_instance_id: workflowId,
      tenant_id: "tenant-A",
      mission_id: `mission-${suffix}`,
      created_at: createdAt,
      payload,
    };

    const first = await persistRecoveryJournalD1(db, input);
    const retry = await persistRecoveryJournalD1(db, input);
    expect(retry).toEqual(first);

    // A new read through the D1 binding verifies persisted state independently
    // of the insert result; no in-memory cache is used by the reader.
    const recovered = await readRecoveryJournalD1(db, workflowId, "tenant-A");
    expect(recovered).not.toBeNull();
    expect(recovered?.payload_digest).toBe(await sha256(recovered!.payload_json));
    expect(JSON.parse(recovered!.payload_json)).toEqual(payload);

    // Tenant B must observe the same result as a missing workflow instance.
    expect(await readRecoveryJournalD1(db, workflowId, "tenant-B")).toBeNull();

    // Reusing the same id with different canonical content is not idempotent.
    await expect(
      persistRecoveryJournalD1(db, {
        ...input,
        payload: { ...payload, recovery: { status: "tampered" } },
      }),
    ).rejects.toThrow("recovery_journal_idempotency_conflict");
  });

  it("rejects a stored payload whose digest no longer matches", async () => {
    const suffix = crypto.randomUUID();
    const workflowId = `staging-tamper-${suffix}`;
    const payload = { tenant: "tenant-A", marker: "integrity-check" };
    await persistRecoveryJournalD1(db, {
      workflow_instance_id: workflowId,
      tenant_id: "tenant-A",
      mission_id: `mission-${suffix}`,
      created_at: new Date().toISOString(),
      payload,
    });

    await db.prepare(
      "UPDATE recovery_workflow_journal SET payload_json = ? WHERE workflow_instance_id = ?",
    ).bind('{"tenant":"tenant-A","marker":"modified"}', workflowId).run();

    await expect(readRecoveryJournalD1(db, workflowId, "tenant-A"))
      .rejects.toThrow("recovery_journal_payload_digest_mismatch");
  });
});
