import { verifySignerRequestAuth } from "../../src/crypto/signer-request-auth";

const config = {
  secret: "aston-test-only-hmac-secret-at-least-32-bytes",
  keyId: "aston-hmac-v2",
  acceptedCredentials: {
    "aston-hmac-v2": "aston-test-only-hmac-secret-at-least-32-bytes",
    "aston-hmac-v1": "aston-previous-test-hmac-secret-32-bytes-min",
  },
  issuerId: "aston-global-issuer",
  audience: "aston-ml-dsa65-signer-staging",
  keyArn: "arn:aws:kms:sa-east-1:123456789012:key/12345678-1234-1234-1234-123456789012",
  now: () => 1_800_000_000_000,
};
const consumed = new Set<string>();

export default {
  async fetch(request: Request): Promise<Response> {
    const body = new Uint8Array(await request.arrayBuffer());
    try {
      const valid = await verifySignerRequestAuth(request, body, config, async nonce => {
        if (consumed.has(nonce)) return false;
        consumed.add(nonce);
        return true;
      });
      return Response.json({ authenticated: valid }, { status: valid ? 200 : 401 });
    } catch {
      return Response.json({ authenticated: false }, { status: 401 });
    }
  },
};
