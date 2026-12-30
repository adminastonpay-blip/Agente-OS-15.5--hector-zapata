/**
 * AWS Lambda HTTP API v2 / Function URL adapter.
 *
 * Keeps the cryptographic signer handler provider-neutral. This module only
 * translates the Lambda event envelope into Web Request/Response objects.
 * Every malformed or unsupported event is rejected without invoking signer.
 */
export interface LambdaHttpApiV2Event {
  version?: string;
  rawPath?: string;
  rawQueryString?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
  requestContext?: {
    http?: { method?: string; protocol?: string; sourceIp?: string };
  };
}

export interface LambdaHttpApiV2Result {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded: true;
}

export type WebRequestHandler = (request: Request) => Promise<Response>;

function decodeEventBody(body: string, encoded: boolean): Uint8Array {
  if (!encoded) return new TextEncoder().encode(body);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body))
    throw new TypeError("lambda_event_body_base64_invalid");
  const binary = atob(body);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function encodeResponseBody(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function toWebRequest(event: LambdaHttpApiV2Event): Request {
  if (event.version !== "2.0" || typeof event.rawPath !== "string" ||
      !event.rawPath.startsWith("/") || typeof event.requestContext?.http?.method !== "string" ||
      !event.headers || typeof event.headers !== "object" || Array.isArray(event.headers) ||
      (event.body !== undefined && event.body !== null && typeof event.body !== "string") ||
      (event.isBase64Encoded !== undefined && typeof event.isBase64Encoded !== "boolean"))
    throw new TypeError("lambda_http_event_invalid");

  const method = event.requestContext.http.method.toUpperCase();
  if (!/^[A-Z]+$/.test(method) || method === "CONNECT" || method === "TRACE")
    throw new TypeError("lambda_http_method_unsupported");

  const headers = new Headers();
  for (const [name, value] of Object.entries(event.headers)) {
    if (typeof value === "string") headers.append(name, value);
  }

  const host = headers.get("host") ?? "lambda.invalid";
  const protocol = event.requestContext.http.protocol?.toLowerCase().startsWith("http:")
    ? "http:" : "https:";
  const query = event.rawQueryString ? `?${event.rawQueryString}` : "";
  const url = `${protocol}//${host}${event.rawPath}${query}`;
  const body = typeof event.body === "string"
    ? decodeEventBody(event.body, event.isBase64Encoded === true)
    : undefined;

  if (method === "GET" || method === "HEAD") {
    if (body && body.length > 0) throw new TypeError("lambda_body_not_allowed_for_method");
    return new Request(url, { method, headers });
  }
  return new Request(url, { method, headers, body: body as BodyInit | undefined });
}

function errorResult(statusCode: number, error: string): LambdaHttpApiV2Result {
  const bytes = new TextEncoder().encode(JSON.stringify({ error }));
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: encodeResponseBody(bytes),
    isBase64Encoded: true,
  };
}

export function createAwsLambdaHttpApiV2Handler(
  webHandler: WebRequestHandler,
): (event: LambdaHttpApiV2Event) => Promise<LambdaHttpApiV2Result> {
  return async (event): Promise<LambdaHttpApiV2Result> => {
    let request: Request;
    try {
      request = toWebRequest(event);
    } catch {
      return errorResult(400, "lambda_request_rejected");
    }

    try {
      const response = await webHandler(request);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const headers: Record<string, string> = {};
      response.headers.forEach((value, name) => { headers[name] = value; });
      return {
        statusCode: response.status,
        headers,
        body: encodeResponseBody(bytes),
        isBase64Encoded: true,
      };
    } catch {
      // Handler/KMS/network failures are service failures, not malformed events.
      // Never return exception text, stack traces, credentials, or request data.
      return errorResult(503, "signer_runtime_unavailable");
    }
  };
}
