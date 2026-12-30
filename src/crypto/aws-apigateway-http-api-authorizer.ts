import {
  verifySignerRequestAuthEnvelope,
  type SignerRequestAuthConfig,
} from "./signer-request-auth.ts";
import type { CloudflareAccessVerifier } from "./cloudflare-access-jwt.ts";

export interface HttpApiV2AuthorizerEvent {
  version?: string;
  type?: string;
  rawPath?: string;
  rawQueryString?: string;
  headers?: Record<string, string | undefined>;
  requestContext?: { http?: { method?: string } };
}
export interface HttpApiV2AuthorizerConfig {
  accessVerifier: CloudflareAccessVerifier;
  signerAuth: SignerRequestAuthConfig;
}
export interface HttpApiV2AuthorizerResponse {
  isAuthorized: boolean;
}

/**
 * API Gateway HTTP API REQUEST authorizer.
 * HTTP API authorizer payloads contain request metadata but not the body.
 * It verifies the signed body-digest claim; the signer integration MUST
 * recompute that digest from the decoded raw body before nonce/KMS.
 */
export function createMlDsa65HttpApiV2Authorizer(
  config: HttpApiV2AuthorizerConfig,
): (event: HttpApiV2AuthorizerEvent) => Promise<HttpApiV2AuthorizerResponse> {
  return async event => {
    try {
      if (event.version !== "2.0" || event.type !== "REQUEST" ||
          typeof event.rawPath !== "string" ||
          (event.rawPath !== "/v1/sign" && event.rawPath !== "/v1/descriptor") ||
          typeof event.requestContext?.http?.method !== "string" ||
          (event.rawQueryString ?? "") !== "" ||
          !event.headers || typeof event.headers !== "object" || Array.isArray(event.headers))
        return { isAuthorized: false };

      const method = event.requestContext.http.method.toUpperCase();
      if ((event.rawPath === "/v1/sign" && method !== "POST") ||
          (event.rawPath === "/v1/descriptor" && method !== "GET"))
        return { isAuthorized: false };

      const headers = new Headers();
      for (const [name, value] of Object.entries(event.headers)) {
        if (typeof value === "string") headers.append(name, value);
      }
      const request = new Request(`https://api-gateway-authorizer.invalid${event.rawPath}`, {
        method, headers,
      });
      if (!await config.accessVerifier.verify(request))
        return { isAuthorized: false };
      if (!await verifySignerRequestAuthEnvelope(request, config.signerAuth))
        return { isAuthorized: false };
      return { isAuthorized: true };
    } catch {
      return { isAuthorized: false };
    }
  };
}
