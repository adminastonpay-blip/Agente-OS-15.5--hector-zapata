output "api_endpoint" {
  description = "The sole API Gateway HTTP API endpoint for staging; null until enabled."
  value       = try(aws_apigatewayv2_api.signer[0].api_endpoint, null)
}

output "api_stage_invoke_url" {
  description = "Explicit staging stage URL; no default stage or custom domain."
  value       = try("${aws_apigatewayv2_api.signer[0].api_endpoint}/staging", null)
}

output "authorizer_role_arn" {
  value       = aws_iam_role.authorizer.arn
  description = "Execution role for the separate Access/HMAC authorizer Lambda."
}

output "signer_role_arn" {
  value       = aws_iam_role.signer.arn
  description = "Execution role for the separate KMS/DynamoDB signer Lambda."
}

output "staging_kms_key_arn" {
  value       = aws_kms_key.ml_dsa65.arn
  description = "Dedicated staging-only ML-DSA-65 KMS key ARN."
}

output "nonce_table_arn" {
  value       = aws_dynamodb_table.nonces.arn
  description = "Permanent replay tombstone table ARN."
}

output "authorizer_cache_ttl_seconds" {
  value       = try(aws_apigatewayv2_authorizer.signer[0].authorizer_result_ttl_in_seconds, null)
  description = "Must remain zero; no authorizer decision caching."
}
