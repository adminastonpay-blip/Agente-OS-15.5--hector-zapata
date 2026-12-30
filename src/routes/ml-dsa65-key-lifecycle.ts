import type { Env, Identity } from "../types";
import { canonicalizeIssuerTrustDescriptor } from "../crypto/sovereign-issuer-identity";
import { issueSafetyApproverToken, verifySafetyApproverToken } from "../core/safety-approver-token";

type EventType = "KEY_REGISTERED" | "KEY_ACTIVATED" | "KEY_ROTATED_IN" | "KEY_RETIRED" | "KEY_REVOKED" | "KEY_COMPROMISE_DECLARED";
type Command = {
  issuer_id: string; key_id: string; event_type: EventType; event_id: string;
  effective_at: string; recorded_at: string; reason_code: string;
  public_key?: { profile_id: "aston.sig.ml-dsa-65.v1"; algorithm: "ML-DSA-65"; encoding: "DER-SPKI"; public_key_spki_der_b64: string; fingerprint_sha256: string };
  rotation?: { replaces_key_id: string; overlap_until: string };
};
type RegistryEvent = Command & {
  schema_version: "1.0.0"; registry_id: string; tenant_id: string; version: number;
  previous_event_hash: string | null;
  actor: { actor_id: string; role: "registry-admin" };
  approval: { approver_id: string; reference: string; command_digest: string };
};
const REGISTRY_ID = "aston-ml-dsa65-global";
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;\nconst ACTOR_SUBJECT = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,255}$/;
const TYPES: EventType[] = ["KEY_REGISTERED", "KEY_ACTIVATED", "KEY_ROTATED_IN", "KEY_RETIRED", "KEY_REVOKED", "KEY_COMPROMISE_DECLARED"];
const PREFIX = "/v1/ml-dsa65/keys";
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function canonical(value: unknown): string { return canonicalizeIssuerTrustDescriptor(value); }
async function digest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
function decodeSubject(token: string): string | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const raw = atob(part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - part.length % 4) % 4));
    const claims = JSON.parse(raw) as Record<string, unknown>;
    return typeof claims.sub === "string" ? claims.sub : null;
  } catch { return null; }
}
function canAdmin(identity: Identity): boolean {
  return identity.method === "access" && !!identity.actor && !!identity.tenant && identity.roles.includes("issuer_admin");
}
function canApprove(identity: Identity): boolean {
  return identity.method === "access" && !!identity.actor && !!identity.tenant && identity.roles.includes("approver");
}
function canResolve(identity: Identity): boolean {
  return identity.method === "access" && !!identity.actor && !!identity.tenant &&
    (identity.roles.includes("issuer_admin") || identity.roles.includes("approver") || identity.roles.includes("issuer_auditor"));
}
/** Map an authenticated human subject to the registry's bounded opaque actor identifier. */
async function registryActorId(subject: string): Promise<string> {
  const digestBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subject));
  const hex = Array.from(new Uint8Array(digestBytes), byte => byte.toString(16).padStart(2, "0")).join("");
  return "access:" + hex;
}
function parseCommand(value: unknown): Command | null {
  if (!object(value) || Object.keys(value).some(k => ![
    "issuer_id", "key_id", "event_type", "event_id", "effective_at", "recorded_at",
    "reason_code", "public_key", "rotation", "version", "previous_event_hash",
  ].includes(k))) return null;
  const c = value as Record<string, unknown>;
  if (typeof c.issuer_id !== "string" || !ID.test(c.issuer_id) ||
      typeof c.key_id !== "string" || !ID.test(c.key_id) ||
      typeof c.event_type !== "string" || !TYPES.includes(c.event_type as EventType) ||
      typeof c.event_id !== "string" || !ID.test(c.event_id) ||
      typeof c.effective_at !== "string" || !Number.isFinite(Date.parse(c.effective_at)) ||
      typeof c.recorded_at !== "string" || !Number.isFinite(Date.parse(c.recorded_at)) ||
      Math.abs(Date.now() - Date.parse(c.recorded_at)) > 120_000 ||
      typeof c.reason_code !== "string" || !ID.test(c.reason_code)) return null;
  if (c.event_type === "KEY_REGISTERED") {
    if (!object(c.public_key) || Object.keys(c.public_key).some(k => ![
      "profile_id", "algorithm", "encoding", "public_key_spki_der_b64", "fingerprint_sha256",
    ].includes(k)) || c.public_key.profile_id !== "aston.sig.ml-dsa-65.v1" ||
        c.public_key.algorithm !== "ML-DSA-65" || c.public_key.encoding !== "DER-SPKI" ||
        typeof c.public_key.public_key_spki_der_b64 !== "string" ||
        typeof c.public_key.fingerprint_sha256 !== "string" || !DIGEST.test(c.public_key.fingerprint_sha256)) return null;
  } else if (c.public_key !== undefined) return null;
  if (c.event_type === "KEY_ROTATED_IN") {
    if (!object(c.rotation) || Object.keys(c.rotation).some(k => !["replaces_key_id", "overlap_until"].includes(k)) ||
        typeof c.rotation.replaces_key_id !== "string" || !ID.test(c.rotation.replaces_key_id) ||
        c.rotation.replaces_key_id === c.key_id || typeof c.rotation.overlap_until !== "string" ||
        !Number.isFinite(Date.parse(c.rotation.overlap_until)) ||
        Date.parse(c.rotation.overlap_until) < Date.parse(c.effective_at)) return null;
  } else if (c.rotation !== undefined) return null;
  return {
    issuer_id: c.issuer_id, key_id: c.key_id, event_type: c.event_type as EventType,
    event_id: c.event_id, effective_at: c.effective_at, recorded_at: c.recorded_at,
    reason_code: c.reason_code,
    ...(c.public_key ? { public_key: c.public_key as Command["public_key"] } : {}),
    ...(c.rotation ? { rotation: c.rotation as Command["rotation"] } : {}),
  };
}
function buildEvent(command: Command, tenant: string, actor: string, approver: string, approvalId: string,
  version: number, previousHash: string | null): RegistryEvent {
  return {
    schema_version: "1.0.0", registry_id: REGISTRY_ID, tenant_id: tenant,
    issuer_id: command.issuer_id, key_id: command.key_id, event_type: command.event_type,
    event_id: command.event_id, effective_at: command.effective_at, recorded_at: command.recorded_at,
    version, previous_event_hash: previousHash,
    actor: { actor_id: actor, role: "registry-admin" },
    approval: { approver_id: approver, reference: approvalId, command_digest: "" },
    reason_code: command.reason_code,
    ...(command.public_key ? { public_key: command.public_key } : {}),
    ...(command.rotation ? { rotation: command.rotation } : {}),
  };
}
function unsignedEvent(event: RegistryEvent) {
  return { ...event, approval: { approver_id: event.approval.approver_id, reference: event.approval.reference } };
}
async function registryFetch(env: Env, path: string, init?: RequestInit): Promise<Response> {
  if (!env.ML_DSA65_KEY_REGISTRY) throw new Error("mldsa65_registry_binding_unavailable");
  const stub = env.ML_DSA65_KEY_REGISTRY.get(env.ML_DSA65_KEY_REGISTRY.idFromName("aston-ml-dsa65-global"));
  return stub.fetch("https://mldsa65-registry.internal" + path, init);
}
async function readHead(env: Env): Promise<{ version: number; event_hash: string | null }> {
  const response = await registryFetch(env, "/v1/events/head");
  if (!response.ok) throw new Error("mldsa65_registry_head_unavailable");
  const body = await response.json() as { ok?: boolean; version?: number; event_hash?: string | null };
  if (body.ok !== true || !Number.isSafeInteger(body.version) ||
      !(body.event_hash === null || (typeof body.event_hash === "string" && DIGEST.test(body.event_hash)))) {
    throw new Error("mldsa65_registry_head_invalid");
  }
  return { version: Number(body.version), event_hash: body.event_hash ?? null };
}
function forward(response: Response): Response {
  return new Response(response.body, { status: response.status, headers: response.headers });
}

export async function handleMlDsa65KeyLifecycle(
  path: string, req: Request, env: Env, identity: Identity,
  json: (data: unknown, status?: number) => Response,
): Promise<Response | null> {
  const approvePath = PREFIX + "/approve";
  const commitPath = PREFIX + "/commit";
  const resolvePath = PREFIX + "/resolve";
  if (![approvePath, commitPath, resolvePath].includes(path)) return null;
  if (!env.ML_DSA65_KEY_REGISTRY) return json({ ok: false, error: "mldsa65_registry_binding_unavailable" }, 503);

  if (path === approvePath && req.method === "POST") {
    if (!canApprove(identity)) return json({ ok: false, error: "verified_access_approver_required" }, 403);
    const body = await req.json<unknown>().catch(() => null);
    if (!object(body)) return json({ ok: false, error: "invalid_mldsa65_approval_command" }, 400);
    const command = parseCommand(body.command);
    if (!command || typeof body.actor_id !== "string" || !ACTOR_SUBJECT.test(body.actor_id) ||
        typeof body.approval_id !== "string" || !ID.test(body.approval_id))
      return json({ ok: false, error: "invalid_mldsa65_approval_command" }, 400);
    if (body.actor_id === identity.actor) return json({ ok: false, error: "requester_cannot_approve_own_key_change" }, 403);
    try {
      const head = await readHead(env);
      const event = buildEvent(command, identity.tenant,
        await registryActorId(body.actor_id), await registryActorId(identity.actor), body.approval_id,
        head.version + 1, head.event_hash);
      const actionDigest = await digest(unsignedEvent(event));
      const approvalToken = await issueSafetyApproverToken(env, {
        sub: identity.actor, tenant_id: identity.tenant, roles: ["approver"],
        approval_id: body.approval_id, action_digest: actionDigest,
      });
      return json({ ok: true, approval_token: approvalToken, action_digest: actionDigest,
        approved_command: { ...command, version: event.version, previous_event_hash: event.previous_event_hash } }, 201);
    } catch {
      return json({ ok: false, error: "mldsa65_approval_or_registry_unavailable" }, 503);
    }
  }

  if (path === commitPath && req.method === "POST") {
    if (!canAdmin(identity)) return json({ ok: false, error: "verified_access_issuer_admin_required" }, 403);
    const body = await req.json<unknown>().catch(() => null);
    if (!object(body) || typeof body.approval_id !== "string" || !ID.test(body.approval_id) ||
        typeof body.approval_token !== "string") return json({ ok: false, error: "invalid_mldsa65_commit" }, 400);
    const command = parseCommand(body.command);
    const approved = body.command as Record<string, unknown>;
    if (!command || !Number.isSafeInteger(approved.version) || Number(approved.version) < 1 ||
        !(approved.previous_event_hash === null || (typeof approved.previous_event_hash === "string" && DIGEST.test(approved.previous_event_hash))))
      return json({ ok: false, error: "invalid_mldsa65_commit" }, 400);
    const approverSubject = decodeSubject(body.approval_token);
    if (!approverSubject || approverSubject === identity.actor) return json({ ok: false, error: "independent_approver_required" }, 403);
    try {
      const event = buildEvent(command, identity.tenant, await registryActorId(identity.actor),
        await registryActorId(approverSubject), body.approval_id, Number(approved.version), approved.previous_event_hash as string | null);
      const actionDigest = await digest(unsignedEvent(event));
      const claims = await verifySafetyApproverToken(env, body.approval_token, {
        approval_id: body.approval_id, tenant_id: identity.tenant, action_digest: actionDigest,
      });
      if (!claims || claims.sub !== approverSubject || !claims.roles.includes("approver"))
        return json({ ok: false, error: "mldsa65_approval_token_invalid_or_out_of_scope" }, 403);
      event.approval.command_digest = actionDigest;
      const response = await registryFetch(env, "/v1/events/append", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event),
      });
      if (!response.ok) return forward(response);
      const appended = await response.json() as { ok?: boolean; version?: number; event_hash?: string };
      if (appended.ok !== true || appended.version !== event.version ||
          typeof appended.event_hash !== "string" || !DIGEST.test(appended.event_hash))
        return json({ ok: false, error: "mldsa65_registry_commit_receipt_invalid" }, 503);
      return json({ ok: true, version: appended.version, event_hash: appended.event_hash, algorithm: "ML-DSA-65" }, 201);
    } catch {
      return json({ ok: false, error: "mldsa65_registry_commit_failed_closed" }, 503);
    }
  }

  if (path === resolvePath && req.method === "POST") {
    if (!canResolve(identity)) return json({ ok: false, error: "verified_access_registry_reader_required" }, 403);
    const body = await req.json<unknown>().catch(() => null);
    if (!object(body) || Object.keys(body).some(k => !["issuer_id", "key_id", "expected_fingerprint_sha256"].includes(k)) ||
        typeof body.issuer_id !== "string" || !ID.test(body.issuer_id) ||
        typeof body.key_id !== "string" || !ID.test(body.key_id) ||
        (body.expected_fingerprint_sha256 !== undefined &&
          (typeof body.expected_fingerprint_sha256 !== "string" || !DIGEST.test(body.expected_fingerprint_sha256))))
      return json({ ok: false, error: "invalid_mldsa65_key_resolution" }, 400);
    try {
      const response = await registryFetch(env, "/v1/keys/resolve", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenant_id: identity.tenant, issuer_id: body.issuer_id, key_id: body.key_id }),
      });
      if (!response.ok) return forward(response);
      const result = await response.json() as { ok?: boolean; key?: { status?: string; algorithm?: string; fingerprint_sha256?: string; tenant_id?: string; issuer_id?: string; key_id?: string } };
      if (result.ok !== true || result.key?.algorithm !== "ML-DSA-65" || result.key.status !== "active" ||
          result.key.tenant_id !== identity.tenant || result.key.issuer_id !== body.issuer_id ||
          result.key.key_id !== body.key_id || !DIGEST.test(result.key.fingerprint_sha256 ?? "") ||
          (body.expected_fingerprint_sha256 !== undefined && result.key.fingerprint_sha256 !== body.expected_fingerprint_sha256)) {
        return json({ ok: false, error: "mldsa65_key_not_registered_active_or_fingerprint_mismatch" }, 403);
      }
      return json({ ok: true, key: result.key, algorithm: "ML-DSA-65" }, 200);
    } catch {
      return json({ ok: false, error: "mldsa65_registry_resolution_failed_closed" }, 503);
    }
  }
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
