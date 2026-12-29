import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = process.cwd();
let worker: ChildProcess | undefined;
let baseUrl = "";
let stateDir = "";
let logs = "";

async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) =>
    server.listen(0, "127.0.0.1", (error) => error ? reject(error) : resolve()),
  );
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()),
  );
  return port;
}

async function startWorker() {
  const wranglerBin = join(root, "node_modules/wrangler/bin/wrangler.js");
  worker = spawn(process.execPath, [
    wranglerBin, "dev", "--local", "--config", "wrangler.recovery-journal-test.toml",
    "--ip", "127.0.0.1", "--port", new URL(baseUrl).port, "--persist-to", stateDir,
  ], {
    cwd: root,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  worker.stdout?.on("data", (chunk) => { logs += String(chunk); });
  worker.stderr?.on("data", (chunk) => { logs += String(chunk); });

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (worker.exitCode !== null && worker.exitCode !== undefined) {
      throw new Error(`Recovery Journal test Worker exited (${worker.exitCode}):\n${logs}`);
    }
    try {
      const response = await fetch(baseUrl + "/journal/read?instance_id=readiness-probe", {
        headers: { authorization: "Bearer test-only-tenant-A-token" },
      });
      if (response.status === 404) return;
    } catch {
      // Wrangler is still starting.
    }
    await delay(500);
  }
  throw new Error(`Recovery Journal test Worker startup timeout:\n${logs}`);
}

async function stopWorker() {
  if (!worker || worker.exitCode !== null) return;
  const current = worker;
  current.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => current.once("exit", () => resolve())),
    delay(10_000),
  ]);
  worker = undefined;
}
async function request(path: string, token: string, init?: RequestInit) {
  return fetch(baseUrl + path, {
    ...init,
    headers: { authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
  });
}
const tokenA = "test-only-tenant-A-token";
const tokenB = "test-only-tenant-B-token";
const createdAt = "2026-12-29T00:00:00.000Z";

test("D1 Recovery Journal persists across Worker restart, is idempotent, and isolates tenants", async () => {
  stateDir = await mkdtemp(join(tmpdir(), "aston-recovery-journal-d1-"));
  baseUrl = `http://127.0.0.1:${await unusedPort()}`;
  await startWorker();

  const recordA = {
    workflow_instance_id: "workflow-instance-tenant-A-001",
    mission_id: "mission-tenant-A-001",
    created_at: createdAt,
    payload: { tenant: "tenant-A", result: { status: "diagnosed" }, trace_id: "trace-A-001" },
  };
  const first = await request("/journal/write", tokenA, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(recordA),
  });
  const firstBody = await first.json() as any;
  assert.equal(first.status, 201, JSON.stringify(firstBody));
  assert.equal(firstBody.persisted, true);
  console.log("PASS: tenant-A Recovery Journal row inserted into isolated local D1.");

  const duplicate = await request("/journal/write", tokenA, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(recordA),
  });
  const duplicateBody = await duplicate.json() as any;
  assert.equal(duplicate.status, 200, JSON.stringify(duplicateBody));
  assert.equal(duplicateBody.duplicate, true);
  assert.equal(duplicateBody.payload_digest, firstBody.payload_digest);
  console.log("PASS: retry of the same Workflow instance returned the original D1 row (idempotent).");

  const changed = { ...recordA, payload: { tenant: "tenant-A", result: { status: "changed" }, trace_id: "trace-A-001" } };
  const conflict = await request("/journal/write", tokenA, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(changed),
  });
  assert.equal(conflict.status, 409);
  console.log("PASS: changed payload for an existing Workflow instance was rejected without overwrite.");

  const recordB = {
    workflow_instance_id: "workflow-instance-tenant-B-001",
    mission_id: "mission-tenant-B-001",
    created_at: createdAt,
    payload: { tenant: "tenant-B", result: { status: "private" }, trace_id: "trace-B-001" },
  };
  const writeB = await request("/journal/write", tokenB, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(recordB),
  });
  assert.equal(writeB.status, 201);
  console.log("PASS: tenant-B Recovery Journal row inserted into isolated local D1.");

  for (const operation of ["read", "sign", "execute", "recover"]) {
    const response = await request(
      operation === "read"
        ? `/journal/read?instance_id=${recordB.workflow_instance_id}`
        : `/journal/${operation}?instance_id=${recordB.workflow_instance_id}`,
      tokenA,
      operation === "read" ? undefined : { method: "POST" },
    );
    assert.equal(response.status, 404, `tenant-A must not ${operation} tenant-B journal`);
  }
  console.log("PASS: tenant-A token cannot read, sign, execute, or recover tenant-B journal (not found / no route).");

  const ownA = await request(`/journal/read?instance_id=${recordA.workflow_instance_id}`, tokenA);
  assert.equal(ownA.status, 200);
  const ownB = await request(`/journal/read?instance_id=${recordB.workflow_instance_id}`, tokenB);
  assert.equal(ownB.status, 200);
  console.log("PASS: each tenant can read only its own journal record.");

  await stopWorker();
  await startWorker();
  const recovered = await request(`/journal/read?instance_id=${recordA.workflow_instance_id}`, tokenA);
  const recoveredBody = await recovered.json() as any;
  assert.equal(recovered.status, 200, JSON.stringify(recoveredBody));
  assert.equal(recoveredBody.record.payload_digest, firstBody.payload_digest);
  assert.deepEqual(JSON.parse(recoveredBody.record.payload_json), recordA.payload);
  console.log("PASS: D1 journal survived Worker process restart and recovered the same trace without loss.");

  const countA = await request("/journal/count", tokenA);
  const countB = await request("/journal/count", tokenB);
  assert.equal((await countA.json() as any).count, 1);
  assert.equal((await countB.json() as any).count, 1);
  console.log("PASS: exactly one durable row per tenant after retry and restart; no duplicate execution record.");
}, { timeout: 180_000 });

after(async () => {
  await stopWorker();
  if (stateDir) await rm(stateDir, { recursive: true, force: true });
});
