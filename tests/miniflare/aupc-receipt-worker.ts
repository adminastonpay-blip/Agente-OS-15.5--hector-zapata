import { AupcReceiptStore } from "../../src/do/aupc-receipt-store.ts";

export { AupcReceiptStore };

const digest = "a".repeat(64);
function claim(tenantId: string, receiptId: string, version: "1.0.0" | "1.1.0" = "1.0.0") {
  return {
    tenant_id: tenantId,
    operation_id: "miniflare-op-0001",
    receipt_id: receiptId,
    source_digest: digest,
    envelope: {
      schema_version: "1.0.0",
      algorithm: "Ed25519",
      signature: "test-signature",
      payload: {
        ...(version === "1.1.0" ? { schema_version: version, correlation: {
          trace_id: "1".repeat(32), request_span_id: "2".repeat(16),
        } } : {}),
        receipt_type: "ASTON_AUPC",
        tenant_id: tenantId,
        receipt_id: receiptId,
        operation: { operation_id: "miniflare-op-0001" },
      },
    },
  };
}

export default {
  async fetch(request: Request, env: any): Promise<Response> {
    try {
      const mode = new URL(request.url).searchParams.get("mode") || "seed";
      if (mode === "ready") return Response.json({ ok: true, ready: true });
      const tenantA = env.AUPC_RECEIPTS.get(env.AUPC_RECEIPTS.idFromName("tenant-a-test-partition"));
      const tenantB = env.AUPC_RECEIPTS.get(env.AUPC_RECEIPTS.idFromName("tenant-b-test-partition"));
      const post = (stub: DurableObjectStub, path: string, body: unknown) =>
        stub.fetch("https://aupc-test.internal" + path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });

      if (mode === "seed") {
        const a = await post(tenantA, "/claim", claim("tenant-a", "receipt-a"));
        const v11 = await post(tenantA, "/claim", {
          ...claim("tenant-a", "receipt-v11", "1.1.0"), operation_id: "miniflare-op-0002",
        });
        const malformed = await post(tenantA, "/claim", {
          ...claim("tenant-a", "receipt-bad", "1.1.0"), operation_id: "miniflare-op-0003",
          envelope: { ...claim("tenant-a", "receipt-bad", "1.1.0").envelope,
            payload: { ...claim("tenant-a", "receipt-bad", "1.1.0").envelope.payload,
              correlation: { trace_id: "bad", request_span_id: "2".repeat(16) } } },
        });
        const b = await post(tenantB, "/claim", claim("tenant-b", "receipt-b"));
        const aBody = await a.json() as any;
        const bBody = await b.json() as any;
        const v11Body = await v11.json() as any;
        const ok = a.status === 201 && aBody.created === true &&
          v11.status === 201 && v11Body.created === true && malformed.status === 400 &&
          b.status === 201 && bBody.created === true;
        return Response.json({ ok, tenantA: aBody, tenantA_v11: v11Body, malformedStatus: malformed.status, tenantB: bBody }, { status: ok ? 200 : 500 });
      }

      const duplicate = await post(tenantA, "/claim", claim("tenant-a", "receipt-a-retry"));
      const duplicateBody = await duplicate.json() as any;
      const lookup = await post(tenantA, "/get", { tenant_id: "tenant-a", receipt_id: "receipt-a" });
      const lookupBody = await lookup.json() as any;
      const crossTenant = await post(tenantB, "/get", { tenant_id: "tenant-b", receipt_id: "receipt-a" });
      const conflict = await post(tenantA, "/claim", {
        ...claim("tenant-a", "receipt-conflict"),
        source_digest: "b".repeat(64),
      });
      const ok = duplicate.status === 200 &&
        duplicateBody.created === false &&
        duplicateBody.receipt_id === "receipt-a" &&
        lookup.status === 200 &&
        lookupBody.envelope?.payload?.receipt_id === "receipt-a" &&
        crossTenant.status === 404 &&
        conflict.status === 409;
      return Response.json({
        ok,
        duplicate: { status: duplicate.status, created: duplicateBody.created, receipt_id: duplicateBody.receipt_id },
        lookupStatus: lookup.status,
        crossTenantStatus: crossTenant.status,
        changedSourceStatus: conflict.status,
      }, { status: ok ? 200 : 500 });
    } catch (error) {
      return Response.json({ ok: false, error: String((error as Error)?.message || error).slice(0, 300) }, { status: 500 });
    }
  },
};
