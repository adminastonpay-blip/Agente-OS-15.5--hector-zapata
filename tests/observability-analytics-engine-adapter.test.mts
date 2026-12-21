import test from "node:test";
import assert from "node:assert/strict";
import {
  adaptAnalyticsEngineRows,
  buildAnalyticsEngineMetricsQuery,
} from "../src/observability/analytics-engine-adapter.ts";
import { evaluateAnomalyPipeline } from "../src/observability/anomaly-pipeline.ts";

const evaluatedAtMs = 1_800_000_000_000;
const currentEndMs = Math.floor(evaluatedAtMs / 60_000) * 60_000;
const currentStartMs = currentEndMs - 60_000;
const scopeFingerprint = "a".repeat(64);

function rows(overrides: Record<number, Partial<{
  sample_count: number;
  error_count: number;
  p95_latency_ms: number | null;
}>> = {}) {
  return Array.from({ length: 6 }, (_, index) => {
    const startMs = currentStartMs - (5 - index) * 60_000;
    return {
      window_start_s: startMs / 1000,
      sample_count: 100,
      error_count: 1,
      p95_latency_ms: 200 + index * 5,
      ...overrides[index],
    };
  });
}

test("builds a bounded, parameterized Analytics Engine SQL query", () => {
  const query = buildAnalyticsEngineMetricsQuery({
    accountTag: "1".repeat(32),
    datasetName: "Engine-Analilycs",
    evaluatedAtMs,
  });
  assert.match(query.query, /events\.analyticsEngine\."Engine-Analilycs"/);
  assert.match(query.query, /COUNT\(\*\) AS sample_count/);
  assert.match(query.query, /SUM\(if\(blob3 = 'server_error'/);
  assert.match(query.query, /quantileExactWeighted\(0\.95\)\(double1, _sample_interval\)/);
  assert.match(query.query, /blob3 = 'server_error'/);
  assert.match(query.query, /LIMIT 6/);
  assert.deepEqual(query.params, [
    "1".repeat(32),
    new Date(currentStartMs - 5 * 60_000).toISOString(),
    new Date(currentEndMs).toISOString(),
  ]);
  assert.ok(!query.query.includes("1".repeat(32)));
});

test("rejects unsafe account, dataset and time parameters", () => {
  assert.throws(() => buildAnalyticsEngineMetricsQuery({
    accountTag: "not-an-account",
    datasetName: "Engine-Analilycs",
    evaluatedAtMs,
  }), /account_tag/);
  assert.throws(() => buildAnalyticsEngineMetricsQuery({
    accountTag: "1".repeat(32),
    datasetName: 'x"; DROP TABLE events',
    evaluatedAtMs,
  }), /dataset_name/);
  assert.throws(() => buildAnalyticsEngineMetricsQuery({
    accountTag: "1".repeat(32),
    datasetName: "Engine-Analilycs",
    evaluatedAtMs: Number.NaN,
  }), /evaluation_time/);
});

test("maps query-shaped weighted aggregates into contiguous evaluator windows", async () => {
  const input = adaptAnalyticsEngineRows({ rows: rows(), evaluatedAtMs, scopeFingerprint });
  assert.equal(input.baselineWindows.length, 5);
  assert.equal(input.currentWindow.windowStartMs, currentStartMs);
  assert.equal(input.currentWindow.sampleCount, 100);
  assert.equal(input.currentWindow.p95LatencyMs, 225);

  const result = await evaluateAnomalyPipeline(input);
  assert.equal(result.evaluation.status, "healthy");
  assert.deepEqual(result.alertCandidates, []);
});

test("missing current data becomes unknown instead of healthy", async () => {
  const input = adaptAnalyticsEngineRows({
    rows: rows().slice(0, 5),
    evaluatedAtMs,
    scopeFingerprint,
  });
  assert.equal(input.currentWindow.sampleCount, 0);
  assert.equal(input.currentWindow.p95LatencyMs, null);
  const result = await evaluateAnomalyPipeline(input);
  assert.equal(result.evaluation.status, "unknown");
  assert.ok(result.alertCandidates.some((candidate) => candidate.code === "insufficient_samples"));
});

test("a gap in baseline history shortens the contiguous baseline", async () => {
  const fixture = rows();
  fixture.splice(2, 1);
  const input = adaptAnalyticsEngineRows({ rows: fixture, evaluatedAtMs, scopeFingerprint });
  assert.equal(input.baselineWindows.length, 2);
  const result = await evaluateAnomalyPipeline(input);
  assert.equal(result.evaluation.status, "unknown");
  assert.ok(result.alertCandidates.some((candidate) => candidate.code === "insufficient_baseline"));
});

test("sparse baseline buckets are not treated as valid history", async () => {
  const fixture = rows({ 4: { sample_count: 2, error_count: 0, p95_latency_ms: null } });
  const input = adaptAnalyticsEngineRows({ rows: fixture, evaluatedAtMs, scopeFingerprint });
  assert.equal(input.baselineWindows.length, 0);
  const result = await evaluateAnomalyPipeline(input);
  assert.equal(result.evaluation.status, "unknown");
});

test("rejects duplicate, misaligned, out-of-range and malformed aggregate rows", () => {
  const valid = rows();
  assert.throws(() => adaptAnalyticsEngineRows({
    rows: [...valid, valid[0]], evaluatedAtMs, scopeFingerprint,
  }), /invalid_analytics_rows/);
  assert.throws(() => adaptAnalyticsEngineRows({
    rows: [{ ...valid[0], window_start_s: valid[0].window_start_s + 1 }],
    evaluatedAtMs, scopeFingerprint,
  }), /duplicate_or_out_of_range/);
  assert.throws(() => adaptAnalyticsEngineRows({
    rows: [{ ...valid[0], error_count: 101 }],
    evaluatedAtMs, scopeFingerprint,
  }), /invalid_analytics_aggregate_row/);
  assert.throws(() => adaptAnalyticsEngineRows({
    rows: [{ ...valid[0], p95_latency_ms: null }],
    evaluatedAtMs, scopeFingerprint,
  }), /missing_p95/);
});

test("rejects raw identifiers in place of a scope fingerprint", () => {
  assert.throws(() => adaptAnalyticsEngineRows({
    rows: rows(), evaluatedAtMs, scopeFingerprint: "tenant-raw-id",
  }), /scopeFingerprint/);
});
