import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const REQUIRED_CREDENTIALS = ["API_KEY", "API_KEY_NEXT", "SENSOR_API_KEY", "PAYMENT_API_KEY", "AUDIT_SECRET"];

export function summarizeCredentialMetadata(settingsPayload, secretPayload) {
  const settings = settingsPayload?.result ?? settingsPayload;
  const rawBindings = Array.isArray(settings?.bindings) ? settings.bindings : [];
  const bindings = rawBindings
    .filter((binding) => typeof binding?.name === "string" && typeof binding?.type === "string")
    .map(({ name, type }) => ({ name, type }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const secretResult = secretPayload?.result ?? secretPayload;
  const secretItems = Array.isArray(secretResult)
    ? secretResult
    : Array.isArray(secretResult?.secrets) ? secretResult.secrets : [];
  const secretNames = secretItems
    .map((item) => item?.name)
    .filter((name) => typeof name === "string")
    .sort();

  const bindingByName = new Map(bindings.map(({ name, type }) => [name, type]));
  return {
    credentials: REQUIRED_CREDENTIALS.map((name) => {
      const bindingType = bindingByName.get(name) ?? null;
      const presentAsSecret = secretNames.includes(name);
      let storageStatus = "absent";
      if (bindingType === "plain_text") storageStatus = presentAsSecret ? "conflicting_metadata" : "plain_text";
      else if (bindingType === "secret_text" && presentAsSecret) storageStatus = "secret";
      else if (bindingType === "secret_text" || presentAsSecret) storageStatus = "inconsistent_metadata";
      return { name, bindingType, presentAsSecret, storageStatus };
    }),
    nonCredentialBindingCount: bindings.filter(({ name }) => !REQUIRED_CREDENTIALS.includes(name)).length,
    secretNames,
  };
}

async function readJson(url, token) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Cloudflare API request failed (HTTP ${response.status})`);
  const payload = await response.json();
  if (payload?.success === false) throw new Error("Cloudflare API returned an unsuccessful response");
  return payload;
}

export async function auditCredentialMetadata({
  accountId,
  scriptName,
  apiToken,
  fetchImpl = fetch,
}) {
  if (!accountId || !/^[a-fA-F0-9]{32}$/.test(accountId)) throw new Error("Valid CLOUDFLARE_ACCOUNT_ID is required");
  if (!scriptName || !/^[a-z0-9_][a-z0-9-_]*$/.test(scriptName)) throw new Error("Valid CLOUDFLARE_WORKER_NAME is required");
  if (!apiToken) throw new Error("CLOUDFLARE_API_TOKEN is required");

  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}`;
  const headers = { Authorization: `Bearer ${apiToken}`, Accept: "application/json" };
  const [settingsResponse, secretsResponse] = await Promise.all([
    fetchImpl(`${base}/settings`, { headers }),
    fetchImpl(`${base}/secrets`, { headers }),
  ]);

  if (!settingsResponse.ok || !secretsResponse.ok) {
    const status = !settingsResponse.ok ? settingsResponse.status : secretsResponse.status;
    throw new Error(`Cloudflare metadata request failed (HTTP ${status}); no response body or secret values were logged`);
  }
  const [settings, secrets] = await Promise.all([settingsResponse.json(), secretsResponse.json()]);
  if (settings?.success === false || secrets?.success === false) {
    throw new Error("Cloudflare rejected a credential metadata request");
  }
  return summarizeCredentialMetadata(settings, secrets);
}

async function main() {
  const result = await auditCredentialMetadata({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    scriptName: process.env.CLOUDFLARE_WORKER_NAME || "agente-os-15-5-hector-zapata",
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
  });
  console.log(JSON.stringify(result, null, 2));
  console.log("Metadata only: credential values were never requested or emitted.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
