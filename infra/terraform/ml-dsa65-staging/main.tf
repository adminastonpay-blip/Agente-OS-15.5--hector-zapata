data "aws_caller_identity" "current" {}
data "aws_partition" "current" {}

resource "aws_kms_key" "ml_dsa65" {
  description              = "ASTON ML-DSA-65 staging signing key; never production."
  customer_master_key_spec = "ML_DSA_65"
  key_usage                = "SIGN_VERIFY"
  deletion_window_in_days  = 30
  is_enabled               = true
  tags                     = { Purpose = "ML-DSA-65-staging-signing" }
}

resource "aws_kms_alias" "ml_dsa65" {
  name          = "alias/aston/ml-dsa65/staging"
  target_key_id = aws_kms_key.ml_dsa65.key_id
}

resource "aws_dynamodb_table" "nonces" {
  name         = var.nonce_table_name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "nonce"

  attribute {
    name = "nonce"
    type = "S"
  }

  server_side_encryption {
    enabled = true
  }

  # Intentionally no TTL: replay tombstones must remain permanent.
  tags = { Purpose = "Permanent-ML-DSA-65-replay-tombstones" }
}

resource "aws_cloudwatch_log_group" "authorizer" {
  name              = "/aws/lambda/${var.authorizer_lambda_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "authorizer" {
  name               = "${var.name_prefix}-authorizer"
  assume_role_policy = file("${path.module}/policies/lambda-trust.json")
}

resource "aws_iam_role" "signer" {
  name               = "${var.name_prefix}-signer"
  assume_role_policy = file("${path.module}/policies/lambda-trust.json")
}

resource "aws_iam_role_policy" "authorizer_logs" {
  name   = "${var.name_prefix}-authorizer-logs"
  role   = aws_iam_role.authorizer.id
  policy = templatefile("${path.module}/policies/authorizer-logs.json.tftpl", {
    log_group_arn = aws_cloudwatch_log_group.authorizer.arn
  })
}

resource "aws_iam_role_policy" "signer" {
  name   = "${var.name_prefix}-signer-runtime"
  role   = aws_iam_role.signer.id
  policy = templatefile("${path.module}/policies/signer-runtime.json.tftpl", {
    kms_key_arn     = aws_kms_key.ml_dsa65.arn
    nonce_table_arn = aws_dynamodb_table.nonces.arn
  })
}

locals {
  authorizer_identity_sources = [
    "$request.header.cf-access-jwt-assertion",
    "$request.header.x-aston-auth-version",
    "$request.header.x-aston-auth-key-id",
    "$request.header.x-aston-issuer",
    "$request.header.x-aston-audience",
    "$request.header.x-aston-key-arn",
    "$request.header.x-aston-issued-at",
    "$request.header.x-aston-nonce",
    "$request.header.x-aston-body-sha256",
    "$request.header.x-aston-signature",
  ]

  authorizer_invoke_arn       = "arn:${data.aws_partition.current.partition}:apigateway:${var.aws_region}:lambda:path/2015-03-31/functions/arn:${data.aws_partition.current.partition}:lambda:${var.aws_region}:${data.aws_caller_identity.current.account_id}:function:${var.authorizer_lambda_name}/invocations"

  signer_lambda_arn           = "arn:${data.aws_partition.current.partition}:lambda:${var.aws_region}:${data.aws_caller_identity.current.account_id}:function:${var.signer_lambda_name}"
}

# Enabled only after the separate, secret-safe Lambda release process has deployed both functions.
resource "aws_apigatewayv2_api" "signer" {
  count         = var.enable_api_gateway ? 1 : 0
  name          = "${var.name_prefix}-http"
  protocol_type = "HTTP"
  description   = "Single staging ingress for the ASTON ML-DSA-65 signer."
}

resource "aws_apigatewayv2_authorizer" "signer" {
  count                             = var.enable_api_gateway ? 1 : 0
  api_id                            = aws_apigatewayv2_api.signer[0].id
  name                              = "${var.name_prefix}-request-authorizer"
  authorizer_type                   = "REQUEST"
  authorizer_uri                    = local.authorizer_invoke_arn
  authorizer_payload_format_version = "2.0"
  enable_simple_responses           = true
  authorizer_result_ttl_in_seconds  = 0
  identity_sources                  = local.authorizer_identity_sources
}

resource "aws_apigatewayv2_integration" "signer" {
  count                  = var.enable_api_gateway ? 1 : 0
  api_id                 = aws_apigatewayv2_api.signer[0].id
  integration_type       = "AWS_PROXY"
  integration_method     = "POST"
  integration_uri        = local.signer_lambda_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 29000
}

resource "aws_apigatewayv2_route" "sign" {
  count              = var.enable_api_gateway ? 1 : 0
  api_id             = aws_apigatewayv2_api.signer[0].id
  route_key          = "POST /v1/sign"
  target             = "integrations/${aws_apigatewayv2_integration.signer[0].id}"
  authorization_type = "CUSTOM"
  authorizer_id      = aws_apigatewayv2_authorizer.signer[0].id
}

resource "aws_apigatewayv2_route" "descriptor" {
  count              = var.enable_api_gateway ? 1 : 0
  api_id             = aws_apigatewayv2_api.signer[0].id
  route_key          = "GET /v1/descriptor"
  target             = "integrations/${aws_apigatewayv2_integration.signer[0].id}"
  authorization_type = "CUSTOM"
  authorizer_id      = aws_apigatewayv2_authorizer.signer[0].id
}

resource "aws_apigatewayv2_stage" "staging" {
  count       = var.enable_api_gateway ? 1 : 0
  api_id      = aws_apigatewayv2_api.signer[0].id
  name        = "staging"
  auto_deploy = true
}

# Lambda permissions remain disabled until both separately deployed functions exist.
resource "aws_lambda_permission" "authorizer_from_api_gateway" {
  count         = var.enable_lambda_permissions ? 1 : 0
  statement_id  = "AllowOnlyThisApiGatewayAuthorizer"
  action        = "lambda:InvokeFunction"
  function_name = var.authorizer_lambda_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.signer[0].execution_arn}/authorizers/${aws_apigatewayv2_authorizer.signer[0].id}"
}

resource "aws_lambda_permission" "signer_from_sign_route" {
  count         = var.enable_lambda_permissions ? 1 : 0
  statement_id  = "AllowOnlyThisApiGatewaySignRoute"
  action        = "lambda:InvokeFunction"
  function_name = var.signer_lambda_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.signer[0].execution_arn}/staging/POST/v1/sign"
}

resource "aws_lambda_permission" "signer_from_descriptor_route" {
  count         = var.enable_lambda_permissions ? 1 : 0
  statement_id  = "AllowOnlyThisApiGatewayDescriptorRoute"
  action        = "lambda:InvokeFunction"
  function_name = var.signer_lambda_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.signer[0].execution_arn}/staging/GET/v1/descriptor"
}
