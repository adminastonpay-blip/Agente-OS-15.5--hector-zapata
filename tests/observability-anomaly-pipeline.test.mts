import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAnomalyPipeline } from "../src/observability/anomaly-pipeline.ts";

const scopeFingerprint = "a".repeat(64);
const baseline = () => [
  { windowStartMs: 1_000, windowEndMs: 61_000, sampleCount: 100, errorCount: 1, p95LatencyMs: 200 },
  { windowStartMs: 61_000, windowEndMs: 121_000, sampleCount: 100, errorCount: 2, p95LatencyMs: 210 },
  { windowStartMs: 121_000, windowEndMs: 181_000, sampleCount: 100, errorCount: 1, p95LatencyMs: 205 },
  { windowStartMs: 181_000, windowEndMs: 241_000, sampleCount: 100, errorCount: 1, p95LatencyMs: 215 },
  { windowStartMs: 241_000, windowEndMs: 301_000, sampleCount: 100, errorCount: 2, p95LatencyMs: 200 },
];
const current = (overrides: Record<string, unknown> = {}) => ({
  windowStartMs: 301_000, windowEndMs: 361_000, sampleCount: 100,
  errorCount: 1, p95LatencyMs: 220, ...overrides,
});
const evaluate = (
  currentWindow = current(),
  baselineWindows = baseline(),
  evaluatedAtMs = 370_000,
  fingerprint = scopeFingerprint,
) => evaluateAnomalyPipeline({
  scopeFingerprint: fingerprint,
  evaluatedAtMs,
  baselineWindows,
  currentWindow,
} as Parameters<typeof evaluateAnomalyPipeline>[0]);

test("healthy aggregate metrics produce no alert candidates", async () => {
  const result = await evaluate();
  assert.equal(result.evaluation.status, "healthy");
  assert.deepEqual(result.alertCandidates, []);
});

test("anomaly evidence becomes a warning alert candidate without performing delivery", async () => {
  const result = await evaluate(current({ errorCount: 5 }));
  assert.equal(result.evaluation.status, "degraded");
  assert.equal(result.alertCandidates.length, 1);
  assert.equal(result.alertCandidates[0].kind, "anomaly");
  assert.equal(result.alertCandidates[0].code, "error_rate_spike");
  assert.equal(result.alertCandidates[0].severity, "warning");
  assert.match(result.alertCandidates[0].dedupeKey, /^[a-f0-9]{64}$/);
});

test("critical aggregate regression preserves critical severity", async () => {
  const result = await evaluate(current({ errorCount: 30 }));
  assert.ok(result.alertCandidates.some((candidate) =>
    candidate.code === "error_rate_spike" && candidate.severity === "critical"));
});

test("stale or under-sampled metrics produce telemetry-quality candidates, never healthy", async () => {
  const stale = await evaluate(current(), baseline(), 600_000);
  assert.equal(stale.evaluation.status, "unknown");
  assert.ok(stale.alertCandidates.some((candidate) =>
    candidate.kind === "telemetry_quality" && candidate.code === "stale_window"));

  const sparse = await evaluate(current({ sampleCount: 3, errorCount: 0, p95LatencyMs: null }));
  assert.equal(sparse.evaluation.status, "unknown");
  assert.ok(sparse.alertCandidates.some((candidate) =>
    candidate.kind === "telemetry_quality" && candidate.code === "insufficient_samples"));
});

test("invalid metrics become critical quality candidates", async () => {
  const result = await evaluate(current({ errorCount: 101 }));
  assert.equal(result.evaluation.status, "unknown");
  assert.ok(result.alertCandidates.some((candidate) =>
    candidate.kind === "telemetry_quality" &&
    candidate.code === "invalid_metrics" &&
    candidate.severity === "critical"));
});

test("dedupe key is stable for repeated scope/window/code and isolated across scopes", async () => {
  const first = await evaluate(current({ errorCount: 5 }));
  const repeated = await evaluate(current({ errorCount: 5 }));
  const otherScope = await evaluate(current({ errorCount: 5 }), baseline(), 370_000, "b".repeat(64));
  assert.equal(first.alertCandidates[0].dedupeKey, repeated.alertCandidates[0].dedupeKey);
  assert.notEqual(first.alertCandidates[0].dedupeKey, otherScope.alertCandidates[0].dedupeKey);
});

test("rejects a malformed scope fingerprint before evaluation", async () => {
  await assert.rejects(
    () => evaluate(current(), baseline(), 370_000, "raw-tenant-id"),
    /scopeFingerprint/,
  );
});

test("alert candidates contain no raw scope or request identifiers", async () => {
  const result = await evaluate(current({ errorCount: 5 }));
  const serialized = JSON.stringify(result.alertCandidates).toLowerCase();
  for (const forbidden of ["tenant_id", "actor_id", "authorization", "api_key", "ip_address", "route", "payload"]) {
    assert.ok(!serialized.includes(forbidden), forbidden);
  }
  assert.ok(!serialized.includes(scopeFingerprint));
});
