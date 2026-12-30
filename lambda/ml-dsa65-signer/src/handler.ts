import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { DescribeKeyCommand, GetPublicKeyCommand, KMSClient, SignCommand } from "@aws-sdk/client-kms";
import { createAwsLambdaHttpApiV2Handler } from "../../../src/crypto/aws-kms-lambda-http-adapter.ts";
import { DynamoDbSignerNonceStore } from "../../../src/crypto/aws-kms-dynamodb-nonce-store.ts";
import { createAwsKmsMlDsa65RuntimeHandler } from "../../../src/crypto/aws-kms-ml-dsa65-runtime-handler.ts";
import { createCloudflareAccessJwtVerifier, guardWithCloudflareAccess } from "../../../src/crypto/cloudflare-access-jwt.ts";
import { createAwsSdkV3KmsPort } from "../../../src/crypto/aws-kms-sdk-v3-port.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("lambda_configuration_missing");
  return value.trim();
}

function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

function createRuntime() {
  const region = required("AWS_REGION");
  const keyArn = required("ASTON_KMS_KEY_ARN");
  const issuerId = required("ASTON_ISSUER_ID");
  const keyId = required("ASTON_KEY_ID");
  const authSecret = required("ASTON_SIGNER_HMAC_SECRET");
  const authKeyId = required("ASTON_SIGNER_HMAC_KEY_ID");
  const authPreviousSecret = optional("ASTON_SIGNER_HMAC_PREVIOUS_SECRET");
  const authPreviousKeyId = optional("ASTON_SIGNER_HMAC_PREVIOUS_KEY_ID");
  const audience = required("ASTON_SIGNER_AUDIENCE");
  const nonceTableName = required("ASTON_NONCE_TABLE_NAME");
  const accessIssuer = required("ASTON_ACCESS_ISSUER");
  const accessAudience = required("ASTON_ACCESS_AUDIENCE");
  const accessAllowedSubjects = required("ASTON_ACCESS_ALLOWED_SUBJECTS").split(",").map(value => value.trim()).filter(Boolean);
  if (accessAllowedSubjects.length === 0 || new Set(accessAllowedSubjects).size !== accessAllowedSubjects.length)
    throw new Error("lambda_access_subject_configuration_invalid");

  if (!/^arn:(aws|aws-us-gov|aws-cn):kms:[a-z0-9-]+:\d{12}:key\/[0-9a-f-]{36}$/i.test(keyArn))
    throw new Error("lambda_kms_key_arn_invalid");
  if (new TextEncoder().encode(authSecret).length < 32 || !audience.trim()) throw new Error("lambda_request_auth_configuration_invalid");

  // Lambda execution-role credentials only. No static credentials are accepted.
  const kmsClient = new KMSClient({ region });
  const dynamodbClient = new DynamoDBClient({ region });
  const kms = createAwsSdkV3KmsPort(kmsClient, {
    DescribeKeyCommand,
    GetPublicKeyCommand,
    SignCommand,
  });
  const nonces = new DynamoDbSignerNonceStore({
    tableName: nonceTableName,
    client: dynamodbClient,
    PutItemCommand,
  });
  const webHandler = createAwsKmsMlDsa65RuntimeHandler(
    { keyArn, issuerId, keyId, audience, authKeyId, authSecret, authPreviousKeyId, authPreviousSecret },
    { kms, nonces },
  );
  const accessVerifier = createCloudflareAccessJwtVerifier({
    issuer: accessIssuer, audience: accessAudience, allowedSubjects: accessAllowedSubjects,
  });
  return createAwsLambdaHttpApiV2Handler(guardWithCloudflareAccess(webHandler, accessVerifier));
}

let cachedHandler: ReturnType<typeof createAwsLambdaHttpApiV2Handler> | undefined;

/** AWS Lambda Node.js 22 entrypoint for HTTP API v2 / Function URL events. */
export async function handler(event: Parameters<ReturnType<typeof createAwsLambdaHttpApiV2Handler>>[0]) {
  try {
    cachedHandler ??= createRuntime();
    return await cachedHandler(event);
  } catch {
    // Never leak configuration values, AWS errors, stack traces, or request data.
    const body = Buffer.from(JSON.stringify({ error: "signer_runtime_unavailable" })).toString("base64");
    return {
      statusCode: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      body,
      isBase64Encoded: true as const,
    };
  }
}
