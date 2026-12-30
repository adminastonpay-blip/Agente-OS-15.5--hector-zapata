import test from "node:test";
import assert from "node:assert/strict";
import { DynamoDbSignerNonceStore } from "../src/crypto/aws-kms-dynamodb-nonce-store.ts";

const nonce = "123e4567-e89b-42d3-a456-426614174000";
class PutItemCommand {
  readonly input: any;
  constructor(input: any) { this.input = input; }
}
class FakeDynamo {
  items = new Map<string, number>();
  calls: any[] = [];
  fail: Error | undefined;
  async send(command: any) {
    this.calls.push(command.input);
    if (this.fail) throw this.fail;
    const item = command.input.Item;
    const key = item.nonce.S;
    const expiry = Number(item.expires_at.N);
    const now = Number(command.input.ExpressionAttributeValues[":now"].N);
    const current = this.items.get(key);
    if (current !== undefined && current > now) {
      const error = new Error("conditional check failed");
      error.name = "ConditionalCheckFailedException";
      throw error;
    }
    this.items.set(key, expiry);
    return {};
  }
}

test("DynamoDB nonce claim uses an atomic conditional PutItem and returns true once", async () => {
  let now = 1_800_000_000_000;
  const client = new FakeDynamo();
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => now,
  });
  assert.equal(await store.claim(nonce, now + 120_000), true);
  assert.equal(client.calls[0].ConditionExpression, "attribute_not_exists(nonce) OR expires_at <= :now");
  assert.equal(client.calls[0].TableName, "aston-signer-nonces");
  assert.equal(await store.claim(nonce, now + 120_000), false);
});

test("expired nonce can be reclaimed even before TTL garbage collection", async () => {
  let now = 1_800_000_000_000;
  const client = new FakeDynamo();
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => now,
  });
  assert.equal(await store.claim(nonce, now + 1_000), true);
  now += 2_000;
  assert.equal(await store.claim(nonce, now + 120_000), true);
});

test("DynamoDB outages propagate and cannot be mistaken for a successful claim", async () => {
  const client = new FakeDynamo();
  client.fail = new Error("dynamodb unavailable");
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => 1_800_000_000_000,
  });
  await assert.rejects(store.claim(nonce, 1_800_000_120_000), /dynamodb unavailable/);
});

test("invalid table names, nonce values and expired claims are rejected", async () => {
  const client = new FakeDynamo();
  assert.throws(() => new DynamoDbSignerNonceStore({
    tableName: "bad/table", client, PutItemCommand,
  }), /nonce_table_name_invalid/);
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => 1_800_000_000_000,
  });
  await assert.rejects(store.claim("not-a-uuid", 1_800_000_120_000), /nonce_claim_invalid/);
  await assert.rejects(store.claim(nonce, 1_799_999_999_000), /nonce_claim_invalid/);
});
