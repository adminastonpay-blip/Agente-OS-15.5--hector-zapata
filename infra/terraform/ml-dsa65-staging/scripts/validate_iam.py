#!/usr/bin/env python3
"""Static least-privilege checks for the staging IAM policy templates."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLICIES = ROOT / "policies"

def load_template(name: str, replacements: dict[str, str]) -> dict:
    raw = (POLICIES / name).read_text(encoding="utf-8")
    for key, value in replacements.items():
        raw = raw.replace("${" + key + "}", value)
    return json.loads(raw)

def actions(policy: dict) -> set[str]:
    return {
        action
        for statement in policy["Statement"]
        for action in (statement["Action"] if isinstance(statement["Action"], list) else [statement["Action"]])
    }

def resources(policy: dict) -> list[str]:
    return [
        resource
        for statement in policy["Statement"]
        for resource in (statement["Resource"] if isinstance(statement["Resource"], list) else [statement["Resource"]])
    ]

authorizer = load_template(
    "authorizer-logs.json.tftpl",
    {"log_group_arn": "arn:aws:logs:us-east-1:111122223333:log-group:/aws/lambda/aston-authorizer"},
)
signer = load_template(
    "signer-runtime.json.tftpl",
    {
        "log_group_arn": "arn:aws:logs:us-east-1:111122223333:log-group:/aws/lambda/aston-signer",
        "kms_key_arn": "arn:aws:kms:us-east-1:111122223333:key/11111111-2222-3333-4444-555555555555",
        "nonce_table_arn": "arn:aws:dynamodb:us-east-1:111122223333:table/aston-nonces",
    },
)

authorizer_actions = actions(authorizer)
assert authorizer_actions == {"logs:CreateLogStream", "logs:PutLogEvents"}, authorizer_actions
assert all(resource.endswith(":*") and ":log-group:/aws/lambda/" in resource for resource in resources(authorizer))

signer_actions = actions(signer)
expected_signer_actions = {
    "logs:CreateLogStream", "logs:PutLogEvents",
    "kms:Sign", "kms:DescribeKey", "kms:GetPublicKey",
    "dynamodb:PutItem",
}
assert signer_actions == expected_signer_actions, signer_actions

kms_statement = next(s for s in signer["Statement"] if s["Sid"] == "SignerUseOnlyStagingMlDsa65Key")
dynamo_statement = next(s for s in signer["Statement"] if s["Sid"] == "SignerWriteOnlyPermanentNonceTable")
assert kms_statement["Resource"] == "arn:aws:kms:us-east-1:111122223333:key/11111111-2222-3333-4444-555555555555"
assert dynamo_statement["Resource"] == "arn:aws:dynamodb:us-east-1:111122223333:table/aston-nonces"
assert "*" not in kms_statement["Resource"]
assert "*" not in dynamo_statement["Resource"]

for resource in resources(signer):
    if ":log-group:" in resource:
        assert resource.endswith(":*"), resource
    else:
        assert "*" not in resource, resource

trust = json.loads((POLICIES / "lambda-trust.json").read_text(encoding="utf-8"))
assert trust["Statement"] == [{
    "Sid": "LambdaAssumeRoleOnly",
    "Effect": "Allow",
    "Principal": {"Service": "lambda.amazonaws.com"},
    "Action": "sts:AssumeRole",
}]
print("PASS: authorizer CloudWatch-only; signer scoped to CloudWatch + exact staging KMS key + exact nonce table.")
