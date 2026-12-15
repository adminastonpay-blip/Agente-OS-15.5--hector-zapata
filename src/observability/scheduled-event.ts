import type { Env } from "../types";

/**
 * The live Worker has a Cron trigger, but no approved scheduled workload is
 * defined in source/configuration. Acknowledge the event without inventing
 * production work; emit a bounded signal so the missing purpose stays visible.
 *
 * This is deliberately a no-op: it does not access D1, queues, Durable Objects,
 * secrets, or external services.
 */
export function handleScheduledEvent(
  _controller: ScheduledController,
  env: Pick<Env, "DEPLOY_PROFILE" | "OBSERVABILITY">,
): void {
  const profile = env.DEPLOY_PROFILE && /^[a-zA-Z0-9._-]{1,80}$/.test(env.DEPLOY_PROFILE)
    ? env.DEPLOY_PROFILE
    : "unknown";

  console.log(JSON.stringify({
    schema: "aston.scheduled.event.v1",
    event: "scheduled.noop",
    status: "unconfigured_noop",
    deploy_profile: profile,
  }));

  try {
    env.OBSERVABILITY?.writeDataPoint({
      blobs: ["scheduled.event", "unconfigured_noop", profile],
      doubles: [0, -1],
      indexes: ["scheduled.event"],
    });
  } catch {
    console.warn(JSON.stringify({
      schema: "aston.telemetry.error.v1",
      sink: "analytics_engine",
      operation: "scheduled.event",
    }));
  }
}
