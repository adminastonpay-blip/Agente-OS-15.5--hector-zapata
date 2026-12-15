import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const production = read("../wrangler.toml");
const integration = read("../wrangler.staging.toml");
const auditOnly = read("../wrangler.audit-only-staging.toml");

const productionDbId = "04ef0fcc-cf13-494c-8752-a300d6e6fe90";
const stagingDbId = "457d72d6-388b-4dad-bdd0-b32d3e905e00";
const integrationQueue = "aston-os-15-5-integration-staging";
const sharedPreviewQueue = "aston-global-queue-preview";

assert.match(production, new RegExp(productionDbId), "Production config must retain its explicitly inventoried D1 ID.");
assert.match(production, /name = "agente-os-15-5-hector-zapata"/, "Production Worker identity changed unexpectedly.");

assert.doesNotMatch(production, /\[\[previews\.queues\.producers\]\]/, "Production Worker must not publish Preview jobs to any queue.");
assert.doesNotMatch(production, new RegExp(sharedPreviewQueue), "Production Worker config must not reference the shared Preview queue.");

assert.match(integration, /name = "aston-os-21x-audit-staging"/, "Legacy integration profile Worker identity changed; review before any deployment.");
assert.match(integration, new RegExp(stagingDbId), "Integration profile must use the dedicated staging D1 ID.");
assert.doesNotMatch(integration, new RegExp(productionDbId), "Integration profile must never reference production D1.");
assert.match(integration, new RegExp('queue = "' + integrationQueue + '"'), "Integration profile must use the dedicated integration queue.");
assert.doesNotMatch(integration, new RegExp(sharedPreviewQueue), "Integration profile must not attach the shared Preview queue.");
assert.match(integration, /\[\[queues\.consumers\]\]/, "Integration profile must declare its dedicated queue consumer.");
assert.match(integration, /index_name = "aston-rag-staging-index"/, "Integration profile must use the staging Vectorize index.");

assert.match(auditOnly, /name = "aston-os-21x-audit-only-staging"/, "Audit-only Worker must remain a distinct identity.");
assert.doesNotMatch(auditOnly, /\[\[d1_databases\]\]|\[\[queues\.(?:producers|consumers)\]\]|\[\[vectorize\]\]|\[\[r2_buckets\]\]|\[\[hyperdrive\]\]/, "Audit-only profile must not acquire data-plane bindings.");

console.log("PASS production D1 identity remains explicitly pinned.");
console.log("PASS integration profile references dedicated staging D1, queue, and Vectorize only.");
console.log("PASS shared Preview queue and production D1 are rejected from integration config.");
console.log("PASS audit-only profile remains separate and has no data-plane bindings.");
