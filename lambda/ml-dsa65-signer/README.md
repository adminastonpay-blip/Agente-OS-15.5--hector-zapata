# ASTON ML-DSA-65 isolated Lambda signer

This package is the deployment composition layer for the existing provider-neutral signer runtime.

## Runtime

- AWS Lambda Node.js 22, API Gateway HTTP API v2 or Lambda Function URL event envelope.
- AWS SDK for JavaScript v3 KMSClient and DynamoDBClient.
- Credentials come only from the Lambda execution role / default AWS credential provider chain. Static access keys are not read.
- The runtime validates the exact KMS key profile before returning a descriptor or signing.
- DynamoDB conditional PutItem is the replay-prevention primitive. TTL is garbage collection only.
- Configuration, KMS, and DynamoDB failures fail closed. No Ed25519 or alternate-algorithm fallback.

## Required environment

- `AWS_REGION`
- `ASTON_KMS_KEY_ARN` — one exact staging ML_DSA_65 key ARN
- `ASTON_ISSUER_ID`
- `ASTON_KEY_ID`
- `ASTON_SIGNER_SERVICE_TOKEN` — inject from the deployment secret manager
- `ASTON_NONCE_TABLE_NAME` — one exact staging nonce table

## Build and package

Run `npm ci` in this directory to install the exact AWS SDK v3 dependency graph from the committed lockfile, then `npm run build`. The build emits `dist/handler.mjs`.

The isolated GitHub Actions workflow `ML-DSA-65 Lambda package validation` runs on the package-validation branch and on pull requests targeting this feature branch. It performs:

- locked dependency installation;
- Node.js 22 TypeScript syntax validation and strict typecheck of the Lambda entrypoint plus imported signer modules;
- an execution test against the built handler proving missing runtime configuration returns only a generic 503 response;
- the esbuild production build;
- assembly and integrity inspection of a deployment ZIP containing the handler and production-only AWS SDK v3 KMS and DynamoDB dependencies.

The ZIP is built and inspected in the ephemeral CI runner; it is not deployed or uploaded. The package is not considered production-verified by these checks.

## Explicit boundaries

This code does not create AWS resources, IAM roles, KMS keys, DynamoDB tables, Lambda functions, API Gateway routes, Cloudflare secrets, Worker bindings, or deployments. The fail-closed entrypoint test uses missing configuration and does not exercise a live AWS account. It is not evidence of a real AWS signature. A separately approved staging provisioning and signing rehearsal is still required, followed by independent OpenSSL 3.5+ verification.
