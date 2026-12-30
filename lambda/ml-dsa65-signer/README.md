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

## Build

Run `npm install` in this directory to resolve the AWS SDK v3 clients and generate the package lockfile, then `npm run build`. The build emits `dist/handler.mjs`; package dependencies remain external and must be included in the Lambda deployment artifact.

Before this package is considered reproducible, commit the generated `package-lock.json` and add a CI job that runs `npm ci` and `npm run build` in this directory.

## Explicit boundaries

This code does not create AWS resources, IAM roles, KMS keys, DynamoDB tables, Lambda functions, API Gateway routes, Cloudflare secrets, Worker bindings, or deployments. It is not evidence of a real AWS signature. A separately approved staging provisioning and signing rehearsal is still required, followed by independent OpenSSL 3.5+ verification.
