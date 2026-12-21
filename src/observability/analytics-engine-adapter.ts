/**
 * Read-only Workers Analytics Engine query contract and strict aggregate-row adapter.
 *
 * This module performs no network I/O and holds no credentials. The authorized
 * caller executes the returned SQL, then passes its rows and an opaque scope
 * fingerprint here. Query failure must be surfaced as unavailable/unknown by
 * the caller; it must never be converted into a healthy evaluation.
 */
import { ANOMALY_THRESHOLDS, type MetricWindow } from "./anomaly-detector.js";
import type { AnomalyPipelineInput } from "./anomaly-pipeline.js";

export const ANALYTICS_WINDOW_MS = 60_000;
export const ANALYTICS_BASELINE_WINDOWS = 5;
export const ANALYTICS_QUERY_ROW_LIMIT = ANALYTICS_BASELINE_WINDOWS + 1;

const SCOPE_FINGERPRINT = /^[a-f0-9]{64}$/;
const ACCOUNT_TAG = /^[a-f0-9]{32}$/;
const DATASET_NAME = /^[A-Za-z0-9_-]{1,128}$/;

export interface AnalyticsEngineQuery {
  query: string;
  params: [string, string, string];
}

export interface AnalyticsEngineAggregateRow {
  window_start_s: unknown;
  sample_count: unknown;
  error_count: unknown;
  p95_latency_ms: unknown;
}

function safeInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

/**
 * Builds a bounded six-minute query for the existing request-span layout:
 * blob3 is the outcome, double1 is duration_ms, and _sample_interval weights
 * adaptively sampled rows. The caller supplies Account Analytics Read scope.
 */
export function buildAnalyticsEngineMetricsQuery(input: {
  accountTag: string;
  datasetName: string;
  evaluatedAtMs: number;
}): AnalyticsEngineQuery {
  if (!ACCOUNT_TAG.test(input.accountTag)) throw new TypeError("invalid_account_tag");
  if (!DATASET_NAME.test(input.datasetName)) throw new TypeError("invalid_dataset_name");
  if (!safeInteger(input.evaluatedAtMs, 1, Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("invalid_evaluation_time");
  }

  const currentWindowEndMs = Math.floor(input.evaluatedAtMs / ANALYTICS_WINDOW_MS) * ANALYTICS_WINDOW_MS;
  const startMs = currentWindowEndMs - ANALYTICS_QUERY_ROW_LIMIT * ANALYTICS_WINDOW_MS;
  if (startMs <= 0) throw new RangeError("evaluation_time_before_supported_epoch");
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(currentWindowEndMs).toISOString();

  return {
    query: `SELECT
  toUnixTimestamp(toStartOfInterval(timestamp, INTERVAL '1' MINUTE)) AS window_start_s,
  SUM(_sample_interval) AS sample_count,
  SUM(_sample_interval * if(blob3 = 'server_error', 1, 0)) AS error_count,
  quantileExactWeighted(0.95)(double1, _sample_interval) AS p95_latency_ms
FROM events.analyticsEngine."${input.datasetName}"
WHERE accountTag = $1
  AND timestamp >= $2
  AND timestamp < $3
  AND blob3 IN ('success', 'redirect', 'client_error', 'server_error')
GROUP BY window_start_s
ORDER BY window_start_s ASC
LIMIT ${ANALYTICS_QUERY_ROW_LIMIT}`,
    params: [input.accountTag, startIso, endIso],
  };
}

/**
 * Converts query rows into exactly one complete current minute and up to five
 * immediately preceding, contiguous baseline minutes. Gaps and sparse baseline
 * buckets shorten the baseline so the evaluator returns unknown rather than
 * treating missing telemetry as healthy or inventing zero-valued history.
 */
export function adaptAnalyticsEngineRows(input: {
  rows: readonly AnalyticsEngineAggregateRow[];
  evaluatedAtMs: number;
  scopeFingerprint: string;
}): AnomalyPipelineInput {
  if (!SCOPE_FINGERPRINT.test(input.scopeFingerprint)) {
    throw new TypeError("scopeFingerprint must be a lowercase SHA-256 fingerprint");
  }
  if (!safeInteger(input.evaluatedAtMs, 1, Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("invalid_evaluation_time");
  }
  if (!Array.isArray(input.rows) || input.rows.length > ANALYTICS_QUERY_ROW_LIMIT) {
    throw new TypeError("invalid_analytics_rows");
  }

  const currentEndMs = Math.floor(input.evaluatedAtMs / ANALYTICS_WINDOW_MS) * ANALYTICS_WINDOW_MS;
  const currentStartMs = currentEndMs - ANALYTICS_WINDOW_MS;
  if (currentStartMs <= 0) throw new RangeError("evaluation_time_before_supported_epoch");

  const byStart = new Map<number, MetricWindow>();
  for (const row of input.rows) {
    if (!row || typeof row !== "object" ||
        !safeInteger(row.window_start_s, 1, Math.floor(Number.MAX_SAFE_INTEGER / 1000)) ||
        !safeInteger(row.sample_count, 0, ANOMALY_THRESHOLDS.maxSamplesPerWindow) ||
        !safeInteger(row.error_count, 0, row.sample_count) ||
        !(row.p95_latency_ms === null ||
          (typeof row.p95_latency_ms === "number" &&
            Number.isFinite(row.p95_latency_ms) && row.p95_latency_ms >= 0))) {
      throw new TypeError("invalid_analytics_aggregate_row");
    }

    const startMs = row.window_start_s * 1000;
    const endMs = startMs + ANALYTICS_WINDOW_MS;
    if (startMs % ANALYTICS_WINDOW_MS !== 0 ||
        startMs < currentStartMs - ANALYTICS_BASELINE_WINDOWS * ANALYTICS_WINDOW_MS ||
        startMs >= currentStartMs ||
        byStart.has(startMs)) {
      throw new TypeError("duplicate_or_out_of_range_analytics_window");
    }
    if (row.sample_count >= ANOMALY_THRESHOLDS.minSamplesPerWindow &&
        typeof row.p95_latency_ms !== "number") {
      throw new TypeError("missing_p95_for_sampled_window");
    }

    byStart.set(startMs, {
      windowStartMs: startMs,
      windowEndMs: endMs,
      sampleCount: row.sample_count,
      errorCount: row.error_count,
      p95LatencyMs: row.p95_latency_ms,
    });
  }

  const baselineWindows: MetricWindow[] = [];
  for (let offset = ANALYTICS_BASELINE_WINDOWS; offset >= 1; offset--) {
    const startMs = currentStartMs - offset * ANALYTICS_WINDOW_MS;
    const window = byStart.get(startMs);
    if (!window ||
        window.sampleCount < ANOMALY_THRESHOLDS.minSamplesPerWindow ||
        typeof window.p95LatencyMs !== "number") {
      continue;
    }
    baselineWindows.push(window);
  }

  // Keep only the contiguous suffix nearest to the current window. A gap must
  // not silently be skipped when constructing a baseline time series.
  while (baselineWindows.length > 0 &&
    baselineWindows[baselineWindows.length - 1].windowEndMs !== currentStartMs) {
    baselineWindows.pop();
  }
  for (let index = baselineWindows.length - 1; index > 0; index--) {
    if (baselineWindows[index - 1].windowEndMs !== baselineWindows[index].windowStartMs) {
      baselineWindows.splice(0, index);
      break;
    }
  }

  const currentWindow = byStart.get(currentStartMs) ?? {
    windowStartMs: currentStartMs,
    windowEndMs: currentEndMs,
    sampleCount: 0,
    errorCount: 0,
    p95LatencyMs: null,
  };

  return {
    scopeFingerprint: input.scopeFingerprint,
    evaluatedAtMs: input.evaluatedAtMs,
    baselineWindows,
    currentWindow,
  };
}
