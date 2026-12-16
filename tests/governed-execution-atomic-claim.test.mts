import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("GOV-ATOMIC-06 / execution consumes approval only after winning an atomic plan claim", () => {
  const source = readFileSync(new URL("../src/agents/governed.ts", import.meta.url), "utf8");
  assert.match(source, /const claimResults = await env\.DB\.batch\(\[/);
  assert.match(source, /UPDATE agent_plans SET status = 'executing'[\s\S]*?status = 'approved'/);
  assert.match(source, /UPDATE agent_plan_approvals SET consumed_at[\s\S]*?changes\(\) = 1/);
  assert.match(source, /status = \?, used_calls = \?, used_cost = \?, updated_at = \? WHERE tenant = \? AND id = \? AND status = 'executing'/);
});

test("GOV-ATOMIC-07 / action state writes remain scoped to tenant, plan and action", () => {
  const source = readFileSync(new URL("../src/agents/governed.ts", import.meta.url), "utf8");
  const updates = [...source.matchAll(/UPDATE agent_actions SET[\s\S]*?WHERE ([^\x60]+)\x60/g)];
  assert.equal(updates.length, 3);
  for (const update of updates) {
    assert.match(update[1], /tenant = \?/);
    assert.match(update[1], /plan_id = \?/);
    assert.match(update[1], /id = \?/);
  }
});
