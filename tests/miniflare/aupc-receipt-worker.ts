import { AupcReceiptStore } from "../../src/do/aupc-receipt-store.ts";

export { AupcReceiptStore };

const digest = "a".repeat(64);
function claim(tenantId: string, receiptId: string, operationId = "miniflare-op-0001") {
  return {
    tenant_id: tenantId,
    operation_id: operationId,
    receipt_id: receiptId,
    source_digest: digest,
    envelope: {
      schema_version: "1.0.0",
      algorithm: "Ed25519",
      signature: "test-signature",
      payload: {
        receipt_type: "ASTON_AUPC",
        tenant_id: tenantId,
        receipt_id: receiptId,
        operation: { operation_id: operationId },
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
        const b = await post(tenantB, "/claim", claim("tenant-b", "receipt-b"));
        const aBody = await a.json() as any;
        const bBody = await b.json() as any;
        const ok = a.status === 201 && aBody.created === true &&
          b.status === 201 && bBody.created === true;
        return Response.json({ ok, tenantA: aBody, tenantB: bBody }, { status: ok ? 200 : 500 });
      }

      if (mode === "concurrent") {
        const attempts = await Promise.all(Array.from({ length: 12 }, (_, index) =>
          post(tenantA, "/claim", claim("tenant-a", `receipt-race-${index}`, "miniflare-concurrent-op-0001"))
        ));
        const results = await Promise.all(attempts.map(async response => ({
          status: response.status,
          body: await response.json() as any,
        })));
        const winners = results.filter(result => result.body.created === true);
        const winnerIds = new Set(results.map(result => result.body.receipt_id));
        const ok = winners.length === 1 &&
          results.every(result => [200, 201].includes(result.status) && result.body.ok === true) &&
          winnerIds.size === 1;
        return Response.json({
          ok,
          attempts: results.length,
          createdCount: winners.length,
          returnedReceiptIds: winnerIds.size,
          statuses: results.map(result => result.status).sort(),
        }, { status: ok ? 200 : 500 });
      }

      if (mode === "fail-closed") {
        const operationMismatch = claim("tenant-a", "receipt-invalid-operation", "invalid-operation-0001");
        operationMismatch.envelope.payload.operation.operation_id = "different-operation-0001";
        const operationMismatchResponse = await post(tenantA, "/claim", operationMismatch);

        const tenantMismatch = claim("tenant-a", "receipt-invalid-tenant");
        tenantMismatch.envelope.payload.tenant_id = "tenant-b";
        const tenantMismatchResponse = await post(tenantA, "/claim", tenantMismatch);

        const malformedJsonResponse = await tenantA.fetch("https://aupc-test.internal/claim", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{",
        });
        const invalidLookupResponse = await post(tenantA, "/get", {
          tenant_id: "",
          receipt_id: "receipt-a",
        });
        const absentOperationMismatch = await post(tenantA, "/get", {
          tenant_id: "tenant-a",
          receipt_id: "receipt-invalid-operation",
        });
        const absentTenantMismatch = await post(tenantA, "/get", {
          tenant_id: "tenant-a",
          receipt_id: "receipt-invalid-tenant",
        });
        const ok = operationMismatchResponse.status === 400 &&
          tenantMismatchResponse.status === 400 &&
          malformedJsonResponse.status === 400 &&
          invalidLookupResponse.status === 400 &&
          absentOperationMismatch.status === 404 &&
          absentTenantMismatch.status === 404;
        return Response.json({
          ok,
          operationMismatchStatus: operationMismatchResponse.status,
          tenantMismatchStatus: tenantMismatchResponse.status,
          malformedJsonStatus: malformedJsonResponse.status,
          invalidLookupStatus: invalidLookupResponse.status,
          invalidClaimsPersisted: absentOperationMismatch.status !== 404 || absentTenantMismatch.status !== 404,
        }, { status: ok ? 200 : 500 });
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
