/**
 * DynamoDB-backed permanent replay tombstones for the isolated ML-DSA-65 signer.
 *
 * A request ID is consumed atomically before KMS is called and is never
 * reusable. Do not configure TTL on this table: deleting a tombstone would
 * make an old signed request replayable again.
 */
import type { SignerNonceStore } from "./aws-kms-ml-dsa65-runtime-handler";

export type DynamoDbAttributeValue = { S: string } | { N: string };
export interface DynamoDbPutItemInput {
  TableName: string;
  Item: Record<string, DynamoDbAttributeValue>;
  ConditionExpression: string;
}
export interface DynamoDbPutItemCommandConstructor {
  new (input: DynamoDbPutItemInput): unknown;
}
export interface DynamoDbNonceClient {
  send(command: unknown): Promise<unknown>;
}
export interface DynamoDbNonceStoreConfig {
  tableName: string;
  client: DynamoDbNonceClient;
  PutItemCommand: DynamoDbPutItemCommandConstructor;
  now?: () => number;
}

export class DynamoDbSignerNonceStore implements SignerNonceStore {
  private readonly now: () => number;
  private readonly config: DynamoDbNonceStoreConfig;

  constructor(config: DynamoDbNonceStoreConfig) {
    if (!/^[A-Za-z0-9_.-]{3,255}$/.test(config.tableName))
      throw new TypeError("nonce_table_name_invalid");
    this.config = config;
    this.now = config.now ?? Date.now;
  }

  async claim(nonce: string): Promise<boolean> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce))
      throw new TypeError("nonce_claim_invalid");

    try {
      await this.config.client.send(new this.config.PutItemCommand({
        TableName: this.config.tableName,
        Item: {
          nonce: { S: nonce },
          created_at: { N: String(Math.floor(this.now() / 1000)) },
        },
        ConditionExpression: "attribute_not_exists(nonce)",
      }));
      return true;
    } catch (error) {
      if (error && typeof error === "object" &&
          "name" in error && (error as { name?: unknown }).name === "ConditionalCheckFailedException")
        return false;
      // Throttling, access denial, timeouts and all other errors propagate:
      // the signing handler converts them to a fail-closed service response.
      throw error;
    }
  }
}
