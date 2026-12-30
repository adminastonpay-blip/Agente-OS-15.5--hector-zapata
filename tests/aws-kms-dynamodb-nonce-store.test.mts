import test from "node:test";
import assert from "node:assert/strict";
import { DynamoDbSignerNonceStore } from "../src/crypto/aws-kms-dynamodb-nonce-store.ts";

const nonce = "123e4567-e89b-42d3-a456-426614174000";
class PutItemCommand {
  readonly input: any;
  constructor(input: any) { this.input = input; }
}
class FakeDynamo {
  items = new Set<string>();
  calls: any[] = [];
  fail: Error | undefined;
  async send(command: any) {
    this.calls.push(command.input);
    if (this.fail) throw this.fail;
    const item = command.input.Item;
    const key = item.nonce.S;
    if (this.items.has(key)) {
      const error = new Error("conditional check failed");
      error.name = "ConditionalCheckFailedException";
      throw error;
    }
    this.items.add(key);
    return {};
  }
}

test("DynamoDB nonce claim uses atomic insert-only condition and succeeds once", async () => {
  let now = 1_800_000_000_000;
  const client = new FakeDynamo();
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => now,
  });
  assert.equal(await store.claim(nonce), true);
  assert.equal(client.calls[0].ConditionExpression, "attribute_not_exists(nonce)");
  assert.equal(client.calls[0].TableName, "aston-signer-nonces");
  assert.equal(client.calls[0].Item.nonce.S, nonce);
  assert.equal(client.calls[0].Item.created_at.N, "1800000000");
  assert.equal("expires_at" in client.calls[0].Item, false);
  assert.equal("ExpressionAttributeValues" in client.calls[0], false);
  assert.equal(await store.claim(nonce), false);
});

test("a consumed request ID remains rejected after arbitrary elapsed time", async () => {
  let now = 1_800_000_000_000;
  const client = new FakeDynamo();
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand, now: () => now,
  });
  assert.equal(await store.claim(nonce), true);
  now += 365 * 24 * 60 * 60 * 1000;
  assert.equal(await store.claim(nonce), false);
  assert.equal(client.items.size, 1);
});

test("DynamoDB outages propagate and cannot be mistaken for a successful claim", async () => {
  const client = new FakeDynamo();
  client.fail = new Error("dynamodb unavailable");
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand,
  });
  await assert.rejects(store.claim(nonce), /dynamodb unavailable/);
});

test("invalid table names and nonce values are rejected", async () => {
  const client = new FakeDynamo();
  assert.throws(() => new DynamoDbSignerNonceStore({
    tableName: "bad/table", client, PutItemCommand,
  }), /nonce_table_name_invalid/);
  const store = new DynamoDbSignerNonceStore({
    tableName: "aston-signer-nonces", client, PutItemCommand,
  });
  await assert.rejects(store.claim("not-a-uuid"), /nonce_claim_invalid/);
});
