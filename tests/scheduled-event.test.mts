import test from "node:test";
import assert from "node:assert/strict";
import { handleScheduledEvent } from "../src/observability/scheduled-event.ts";

function captureLogs(run: () => void) {
  const originalLog = console.log;
  const originalWarn = console.warn;
  const logs: string[] = [];
  const warnings: string[] = [];
  console.log = (value?: unknown) => logs.push(String(value));
  console.warn = (value?: unknown) => warnings.push(String(value));
  try {
    run();
  } finally {
    console.log = originalLog;
    console.warn = originalWarn;
  }
  return { logs, warnings };
}

test("acknowledges an unconfigured cron as a safe no-op and emits bounded telemetry", () => {
  const points: any[] = [];
  let databaseTouched = false;
  const env = {
    DEPLOY_PROFILE: "production",
    DB: { prepare() { databaseTouched = true; throw new Error("must not run"); } },
    OBSERVABILITY: { writeDataPoint(point: unknown) { points.push(point); } },
  } as any;

  const { logs, warnings } = captureLogs(() =>
    handleScheduledEvent({ cron: "*/30 * * * *", scheduledTime: 1 } as any, env)
  );

  assert.equal(databaseTouched, false);
  assert.equal(warnings.length, 0);
  assert.equal(logs.length, 1);
  assert.deepEqual(JSON.parse(logs[0]), {
    schema: "aston.scheduled.event.v1",
    event: "scheduled.noop",
    status: "unconfigured_noop",
    deploy_profile: "production",
  });
  assert.equal(points.length, 1);
  assert.deepEqual(points[0].blobs, ["scheduled.event", "unconfigured_noop", "production"]);
  assert.deepEqual(points[0].indexes, ["scheduled.event"]);
});

test("telemetry sink failure does not fail or expose exception details", () => {
  const { logs, warnings } = captureLogs(() =>
    handleScheduledEvent({ cron: "*/30 * * * *", scheduledTime: 1 } as any, {
      DEPLOY_PROFILE: "unsafe profile with customer data",
      OBSERVABILITY: { writeDataPoint() { throw new Error("private sink detail"); } },
    } as any)
  );

  assert.equal(logs.length, 1);
  assert.equal(JSON.parse(logs[0]).deploy_profile, "unknown");
  assert.equal(warnings.length, 1);
  assert.ok(!warnings[0].includes("private sink detail"));
});
