import {
  createMlDsa65HttpApiV2Authorizer,
  type HttpApiV2AuthorizerEvent,
} from "../../../src/crypto/aws-apigateway-http-api-authorizer.ts";
import { createCloudflareAccessJwtVerifier } from "../../../src/crypto/cloudflare-access-jwt.ts";
import type { SignerRequestAuthConfig } from "../../../src/crypto/signer-request-auth.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("authorizer_configuration_missing");
  return value.trim();
}
function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}
function createAuthorizer() {
  const authSecret = required("ASTON_SIGNER_HMAC_SECRET");
  const authKeyId = required("ASTON_SIGNER_HMAC_KEY_ID");
  const previousSecret = optional("ASTON_SIGNER_HMAC_PREVIOUS_SECRET");
  const previousKeyId = optional("ASTON_SIGNER_HMAC_PREVIOUS_KEY_ID");
  if ((previousSecret === undefined) !== (previousKeyId === undefined))
    throw new Error("authorizer_previous_credential_pair_invalid");
  const acceptedCredentials: Record<string, string> = { [authKeyId]: authSecret };
  if (previousSecret && previousKeyId) acceptedCredentials[previousKeyId] = previousSecret;

  const signerAuth: SignerRequestAuthConfig = {
    secret: authSecret,
    keyId: authKeyId,
    acceptedCredentials,
    issuerId: required("ASTON_ISSUER_ID"),
    audience: required("ASTON_SIGNER_AUDIENCE"),
    keyArn: required("ASTON_KMS_KEY_ARN"),
  };
  const accessVerifier = createCloudflareAccessJwtVerifier({
    issuer: required("ASTON_ACCESS_ISSUER"),
    audience: required("ASTON_ACCESS_AUDIENCE"),
    allowedSubjects: required("ASTON_ACCESS_ALLOWED_SUBJECTS")
      .split(",").map(value => value.trim()).filter(Boolean),
  });
  return createMlDsa65HttpApiV2Authorizer({ accessVerifier, signerAuth });
}

let cachedAuthorizer: ReturnType<typeof createAuthorizer> | undefined;

/** Separate API Gateway REQUEST authorizer; intentionally has no AWS SDK/KMS dependency. */
export async function handler(event: HttpApiV2AuthorizerEvent) {
  try {
    cachedAuthorizer ??= createAuthorizer();
    return await cachedAuthorizer(event);
  } catch {
    return { isAuthorized: false };
  }
}
