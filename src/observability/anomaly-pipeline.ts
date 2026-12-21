/**
 * Pure orchestration boundary from authorized aggregate metrics to alert candidates.
 *
 * The caller is responsible for authenticating and authorizing the source scope
 * before invoking this module. No source query, persistence, delivery, or action
 * is performed here. A candidate is an operator signal, not an automated response.
 */
import {
  evaluateMetricAnomalies,
  type AnomalyEvaluationInput,
  type AnomalyEvidence,
  type AnomalyCode,
  type AnomalySeverity,
} from "./anomaly-detector.js";

export interface AnomalyPipelineInput extends AnomalyEvaluationInput {
  /**
   * Opaque, scope-specific SHA-256 fingerprint produced by the authorized caller.
   * Never pass a raw tenant, actor, route, or customer identifier.
   */
  scopeFingerprint: string;
}

export interface AlertCandidate {
  schema: "aston.observability.alert-candidate.v1";
  kind: "anomaly" | "telemetry_quality";
  code: AnomalyCode;
  severity: AnomalySeverity;
  windowStartMs: number;
  windowEndMs: number;
  /** Stable per scope, anomaly code, and evaluated window; not an alert delivery ID. */
  dedupeKey: string;
}

export interface AnomalyPipelineEvidence {
  schema: "aston.observability.pipeline.v1";
  evaluation: AnomalyEvidence;
  alertCandidates: AlertCandidate[];
}

const SCOPE_FINGERPRINT = /^[a-f0-9]{64}$/;

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function alertKind(code: AnomalyCode): AlertCandidate["kind"] {
  return code === "error_rate_spike" || code === "p95_latency_spike"
    ? "anomaly"
    : "telemetry_quality";
}

/**
 * Evaluates one already-authorized aggregate scope and projects deterministic
 * alert candidates. Repeated evaluation of the same scope/window/code produces
 * the same dedupe key. This function does not send or persist alerts.
 */
export async function evaluateAnomalyPipeline(
  input: AnomalyPipelineInput,
): Promise<AnomalyPipelineEvidence> {
  if (!SCOPE_FINGERPRINT.test(input.scopeFingerprint)) {
    throw new TypeError("scopeFingerprint must be a lowercase SHA-256 fingerprint");
  }

  const evaluationInput: AnomalyEvaluationInput = {
    evaluatedAtMs: input.evaluatedAtMs,
    baselineWindows: input.baselineWindows,
    currentWindow: input.currentWindow,
  };
  const evaluation = await evaluateMetricAnomalies(evaluationInput);
  const alertCandidates = await Promise.all(evaluation.anomalies.map(async (anomaly) => ({
    schema: "aston.observability.alert-candidate.v1" as const,
    kind: alertKind(anomaly.code),
    code: anomaly.code,
    severity: anomaly.severity,
    windowStartMs: evaluation.current.windowStartMs,
    windowEndMs: evaluation.current.windowEndMs,
    dedupeKey: await sha256([
      "aston.observability.alert-dedupe.v1",
      input.scopeFingerprint,
      anomaly.code,
      evaluation.current.windowStartMs,
      evaluation.current.windowEndMs,
    ].join("|")),
  })));

  return {
    schema: "aston.observability.pipeline.v1",
    evaluation,
    alertCandidates,
  };
}
