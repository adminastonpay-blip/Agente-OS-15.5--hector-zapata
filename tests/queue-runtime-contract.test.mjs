import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const wrangler = read("../wrangler.toml");
const worker = read("../src/index.ts");
const etl = read("../src/etl.ts");
const recovery = read("../src/workflows/recovery.ts");
const journalRouting = read("../src/core/recovery-journal-routing.ts");
const legacyMissionConsumer = read("../src/queue/consumer.ts");
const supervisor = read("../src/do/supervisor.ts");

test("configured queue producer is ETL and no production consumer is enabled", () => {
  assert.match(wrangler, /\[\[queues\.producers\]\][\s\S]*?binding\s*=\s*"ETL_QUEUE"[\s\S]*?queue\s*=\s*"aston-global-queue"/);
  assert.doesNotMatch(wrangler, /^\s*\[\[queues\.consumers\]\]\s*$/m);
});

test("Worker queue entrypoint routes only to the ETL handler", () => {
  assert.match(worker, /import\s*\{\s*handleETLQueue\s*\}\s*from\s*["']\.\/etl["']/);
  assert.match(worker, /async\s+queue\s*\(batch:\s*MessageBatch<any>,\s*env:\s*Env\)[\s\S]{0,160}handleETLQueue\(batch,\s*env\)/);
  assert.doesNotMatch(worker, /consumeMissions/);
});

test("ETL processing fails closed when persistence, vector index, tenant, or actor is absent", () => {
  assert.match(etl, /if\s*\(!db\s*\|\|\s*!vectorize\)\s*throw/);
  assert.match(etl, /requireTenant\(job\?\.tenant\)/);
  assert.match(etl, /if\s*\(!actor\)\s*throw/);
  assert.match(etl, /catch\s*\{\s*msg\.retry\(\)/);
});

test("Recovery remains a separately authenticated Workflow, not a generic queue mission route", () => {
  assert.match(recovery, /MissionTokenVerifier\.fromBase64UrlPublicKey/);
  assert.match(recovery, /hashRecoveryMission/);
  assert.match(recovery, /consumeMissionToken/);
  assert.match(recovery, /persistRecoveryJournal\(/);
  assert.match(journalRouting, /RECOVERY_JOURNAL_DB/);
  assert.match(journalRouting, /r2-compatibility-fallback/);
  assert.match(journalRouting, /recovery_journal_d1_or_r2_binding_required/);
  assert.match(journalRouting, /must never trigger the legacy R2 compatibility path/);
  assert.match(recovery, /manual_action_required_automation_disabled/);
  assert.match(legacyMissionConsumer, /\/assign-mission/);
  assert.doesNotMatch(supervisor, /\/assign-mission/);
  assert.match(supervisor, /u\.pathname !== "\/plan"/);
});
