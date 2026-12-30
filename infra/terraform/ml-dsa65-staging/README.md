# ASTON ML-DSA-65 isolated staging infrastructure

Status: **IaC specification only — not applied; no AWS resources created.**

The stack is pinned to us-east-1 and isolated from production. It does not reference sos-db, production Workers, production KMS keys, or production DynamoDB tables.

## Ingress topology

- One API Gateway HTTP API is the only public ingress.
- Exactly two routes: POST /v1/sign and GET /v1/descriptor.
- Both routes use the same REQUEST Lambda authorizer.
- Authorizer payload format 2.0, simple responses enabled, result TTL set to zero.
- Ten identity sources are explicitly declared in main.tf.
- No $default route, wildcard route, custom domain, CORS configuration, or Lambda Function URL resource.
- API Gateway creation is gated by enable_api_gateway=false until both Lambda functions exist.
- Lambda invoke permissions are separately gated by enable_lambda_permissions=false until API Gateway and both functions exist.

## IAM separation

Authorizer role:
- logs:CreateLogStream
- logs:PutLogEvents
- Both actions scoped to the authorizer's own CloudWatch log group.
- No KMS, DynamoDB, Lambda invoke, Secrets Manager, SSM, or IAM permissions.

Signer role:
- kms:Sign, kms:DescribeKey, kms:GetPublicKey scoped to the exact staging ML-DSA-65 key ARN.
- dynamodb:PutItem scoped to the exact staging nonce-table ARN.
- No CloudWatch, wildcard resources, kms:*, dynamodb:*, or read/list/delete permissions.

The authorizer CloudWatch log stream child resource uses a constrained :* suffix because Lambda creates dynamic log stream names. This is the only IAM wildcard, restricted to the authorizer's own log group; there are no wildcard API routes, KMS resources, or DynamoDB resources. The signer role has no wildcard resources.

## Secrets and Terraform state boundary

Terraform deliberately does NOT manage either Lambda function resource or its environment variables. The AWS Lambda provider reads function environment configuration during refresh; managing HMAC-bearing environment variables with Terraform could place secret values in state even if lifecycle ignore rules were configured.

The two functions are deployed separately by a secure release job using the split artifacts from PR #434:
- authorizer.zip
- signer.zip

That release job injects ASTON_SIGNER_HMAC_SECRET and optional ASTON_SIGNER_HMAC_PREVIOUS_SECRET from the CI secret store. Use an ephemeral runner, disable shell tracing, never print environment payloads, and never write secret-bearing files into Git or the Terraform workspace. Access issuer, audience and allowed subject configuration are non-secret deployment configuration and are supplied by that release job.

Terraform state therefore contains resource metadata and ARNs only, never HMAC values, Access tokens, JWTs, or private key material. Before any apply, configure an encrypted remote state backend with locking and restricted access. No backend configuration or state file is included in this PR.

## Staged execution order — each apply requires separate explicit approval

1. Review this Draft PR and its CI checks.
2. After explicit approval, configure an encrypted remote state backend and a dedicated AWS staging account/role.
3. Apply the foundational stack to create only the dedicated staging KMS key, nonce table, IAM roles and authorizer log group. API Gateway remains disabled by default.
4. Deploy both Lambda artifacts through the secure release process, assigning the Terraform-created execution role ARNs and injecting secrets outside Terraform. Verify the authorizer and signer each use only their designated role.
5. Set enable_api_gateway=true and apply to create the one HTTP API, authorizer, integration, two exact routes and staging stage.
6. Set enable_lambda_permissions=true and apply only after verifying both functions; this adds three route-scoped API Gateway invoke permissions.
7. Run staging negative tests for missing/forged JWT, missing/invalid HMAC, replay, body tamper and direct invocation. Verify the authorizer has no KMS/DynamoDB permissions or calls.

No step above is executed by this PR. Never run terraform apply without a separate explicit approval.

## Static validation

From repository root:

    terraform -chdir=infra/terraform/ml-dsa65-staging fmt -check -recursive
    terraform -chdir=infra/terraform/ml-dsa65-staging init -backend=false -input=false
    terraform -chdir=infra/terraform/ml-dsa65-staging validate
    python infra/terraform/ml-dsa65-staging/scripts/validate_iam.py

CI runs the same checks. It does not authenticate to AWS, run a plan, create resources, or run apply.
