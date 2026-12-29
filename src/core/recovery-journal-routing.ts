import { persistRecoveryJournalD1 } from "./recovery-journal-d1";

export interface RecoveryJournalRoutingEnv {
  RECOVERY_JOURNAL_DB?: D1Database;
  JOURNAL?: Pick<R2Bucket, "put">;
}

export interface RecoveryJournalRoutingInput {
  workflow_instance_id: string;
  tenant_id: string;
  mission_id: string;
  created_at: string;
  payload: Record<string, unknown>;
  compatibility_payload: Record<string, unknown>;
}

/**
 * D1 is authoritative whenever the binding exists. A D1 error propagates and
 * must never trigger the legacy R2 compatibility path. R2 is considered only
 * when no D1 binding is configured at all.
 */
export async function persistRecoveryJournal(
  env: RecoveryJournalRoutingEnv,
  input: RecoveryJournalRoutingInput,
): Promise<{ persisted: true; backend: "d1" | "r2-compatibility-fallback" }> {
  if (env.RECOVERY_JOURNAL_DB) {
    await persistRecoveryJournalD1(env.RECOVERY_JOURNAL_DB, {
      workflow_instance_id: input.workflow_instance_id,
      tenant_id: input.tenant_id,
      mission_id: input.mission_id,
      created_at: input.created_at,
      payload: input.payload,
    });
    return { persisted: true, backend: "d1" };
  }

  if (env.JOURNAL) {
    await env.JOURNAL.put(
      `workflows/${input.workflow_instance_id}/result.json`,
      JSON.stringify(input.compatibility_payload),
    );
    return { persisted: true, backend: "r2-compatibility-fallback" };
  }

  throw new Error("recovery_journal_d1_or_r2_binding_required");
}
