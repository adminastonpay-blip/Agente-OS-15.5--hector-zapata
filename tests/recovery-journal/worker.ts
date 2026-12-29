import { persistRecoveryJournalD1, readRecoveryJournalD1 } from "../../src/core/recovery-journal-d1";

interface TestEnv {
  RECOVERY_JOURNAL_DB: D1Database;
}
const SCHEMA = `CREATE TABLE IF NOT EXISTS recovery_workflow_journal (
  workflow_instance_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 64),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
)`;

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}
function tenantFromToken(request: Request): string | null {
  const token = request.headers.get("authorization");
  if (token === "Bearer test-only-tenant-A-token") return "tenant-A";
  if (token === "Bearer test-only-tenant-B-token") return "tenant-B";
  return null;
}

export default {
  async fetch(request: Request, env: TestEnv): Promise<Response> {
    try {
      await env.RECOVERY_JOURNAL_DB.prepare(SCHEMA).run();
      const tenant = tenantFromToken(request);
      if (!tenant) return json({ error: "unauthorized" }, 401);
      const url = new URL(request.url);

      if (request.method === "POST" && url.pathname === "/journal/write") {
        const body = await request.json() as {
          workflow_instance_id: string;
          mission_id: string;
          created_at: string;
          payload: Record<string, unknown>;
        };
        const existing = await readRecoveryJournalD1(
          env.RECOVERY_JOURNAL_DB, body.workflow_instance_id, tenant,
        );
        const row = await persistRecoveryJournalD1(env.RECOVERY_JOURNAL_DB, {
          ...body,
          tenant_id: tenant,
        });
        return json({
          persisted: true,
          duplicate: existing !== null,
          workflow_instance_id: row.workflow_instance_id,
          tenant_id: row.tenant_id,
          payload_digest: row.payload_digest,
        }, existing ? 200 : 201);
      }

      if (request.method === "GET" && url.pathname === "/journal/read") {
        const instanceId = url.searchParams.get("instance_id") ?? "";
        const row = await readRecoveryJournalD1(env.RECOVERY_JOURNAL_DB, instanceId, tenant);
        return row ? json({ record: row }) : json({ error: "not_found" }, 404);
      }
      if (request.method === "GET" && url.pathname === "/journal/count") {
        const result = await env.RECOVERY_JOURNAL_DB.prepare(
          "SELECT COUNT(*) AS count FROM recovery_workflow_journal WHERE tenant_id = ?",
        ).bind(tenant).first<{ count: number }>();
        return json({ count: Number(result?.count ?? 0) });
      }

      // The product has no journal signing or execution API. These routes remain absent;
      // the harness verifies a foreign record cannot be fetched as a prerequisite.
      return json({ error: "not_found" }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown_error";
      const conflict = message.includes("idempotency_conflict") ||
        message.includes("tenant_conflict");
      return json({ error: conflict ? "conflict" : "journal_unavailable" }, conflict ? 409 : 503);
    }
  },
};
