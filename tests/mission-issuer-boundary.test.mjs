import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const sourceRoot = join(root, "src");

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\\.(?:ts|mts|js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceFiles(sourceRoot);
const source = files.map((path) => readFileSync(path, "utf8")).join("\\n");
const wrangler = readFileSync(join(root, "wrangler.toml"), "utf8");
const issuerTests = readFileSync(join(root, "tests/token-issuer.test.mts"), "utf8");
const e2eTests = readFileSync(join(root, "tests/recovery-e2e.test.mts"), "utf8");

test("production source does not instantiate the mission-token issuer", () => {
  assert.doesNotMatch(source, /\\bnew\\s+TokenIssuer\\s*\\(/);
});

test("production source does not instantiate an unreviewed KMS signer adapter", () => {
  assert.doesNotMatch(source, /\\bnew\\s+KmsSignatureProvider\\s*\\(/);
});

test("the KMS adapter remains an injected interface, not a bundled cloud client", () => {
  const adapter = readFileSync(join(sourceRoot, "core/signature-adapter.ts"), "utf8");
  assert.match(adapter, /interface RemoteKmsEd25519Client/);
  assert.match(adapter, /signEd25519\\(keyId: string, data: Uint8Array\\)/);
  assert.doesNotMatch(adapter, /from ["']@aws-sdk\\//);
  assert.doesNotMatch(adapter, /from ["']@google-cloud\\//);
  assert.doesNotMatch(adapter, /from ["']@azure\\//);
});

test("Recovery remains verifier-only at the Worker boundary", () => {
  assert.match(wrangler, /binding = "RECOVERY_WORKFLOW"/);
  assert.doesNotMatch(wrangler, /MISSION_TOKEN_PRIVATE_KEY|MISSION_TOKEN_SIGNING_KEY/);
  assert.doesNotMatch(source, /MISSION_TOKEN_PRIVATE_KEY|MISSION_TOKEN_SIGNING_KEY/);
});

test("existing issuer integration tests use ephemeral keys and mocks only", () => {
  assert.match(issuerTests, /generateKey/);
  assert.match(e2eTests, /kmsMock/);
  assert.match(e2eTests, /new KmsSignatureProvider\\(kmsMock/);
  assert.doesNotMatch(e2eTests, /aws-sdk|google-cloud|azure/);
});
