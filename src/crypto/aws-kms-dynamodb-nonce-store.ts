/**
 * DynamoDB-backed atomic nonce claim for the isolated ML-DSA-65 signer.
 *
 * The caller supplies the AWS SDK v3 client and PutItemCommand constructor.
 * A conditional PutItem is the replay-prevention primitive; DynamoDB TTL is
 * only asynchronous garbage collection and is never trusted for correctness.
 */
import type { SignerNonceStore } from "./aws-kms-ml-dsa65-runtime-handler";

export interface DynamoDbAttributeValue {
  S?: string;
  N?: string;
}
export interface DynamoDbPutItemInput {
  TableName: string;
  Item: Record<string, DynamoDbAttributeValue>;
  ConditionExpression: string;
  ExpressionAttributeValues: Record<string, DynamoDbAttributeValue>;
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

  constructor(private readonly config: DynamoDbNonceStoreConfig) {
    if (!/^[A-Za-z0-9_.-]{3,255}$/.test(config.tableName))
      throw new TypeError("nonce_table_name_invalid");
    this.now = config.now ?? Date.now;
  }

  async claim(nonce: string, expiresAt: number): Promise<boolean> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce) ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= this.now())
      throw new TypeError("nonce_claim_invalid");

    const nowSeconds = Math.floor(this.now() / 1000);
    const expirySeconds = Math.ceil(expiresAt / 1000);
    try {
      await this.config.client.send(new this.config.PutItemCommand({
        TableName: this.config.tableName,
        Item: {
          nonce: { S: nonce },
          expires_at: { N: String(expirySeconds) },
          created_at: { N: String(nowSeconds) },
        },
        ConditionExpression: "attribute_not_exists(nonce) OR expires_at <= :now",
        ExpressionAttributeValues: { ":now": { N: String(nowSeconds) } },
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
