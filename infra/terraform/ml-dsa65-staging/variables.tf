variable "aws_region" {
  description = "AWS region dedicated to isolated ML-DSA-65 staging."
  type        = string
  default     = "us-east-1"

  validation {
    condition     = var.aws_region == "us-east-1"
    error_message = "This isolated staging stack is intentionally pinned to us-east-1."
  }
}

variable "name_prefix" {
  description = "Stable lowercase resource prefix."
  type        = string
  default     = "aston-ml-dsa65-staging"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{5,40}$", var.name_prefix))
    error_message = "name_prefix must be lowercase DNS-safe text."
  }
}

variable "authorizer_lambda_name" {
  description = "Name reserved for the separately deployed authorizer Lambda."
  type        = string
  default     = "aston-ml-dsa65-authorizer-staging"
}

variable "signer_lambda_name" {
  description = "Name reserved for the separately deployed signer Lambda."
  type        = string
  default     = "aston-ml-dsa65-signer-staging"
}

variable "enable_api_gateway" {
  description = "Enable only after both Lambda functions are deployed with the expected execution roles."
  type        = bool
  default     = false
}

variable "enable_lambda_permissions" {
  description = "Enable only after API Gateway and both Lambda functions exist."
  type        = bool
  default     = false

  validation {
    condition     = !var.enable_lambda_permissions || var.enable_api_gateway
    error_message = "Lambda invoke permissions require enable_api_gateway=true."
  }
}

variable "nonce_table_name" {
  description = "DynamoDB replay-tombstone table name."
  type        = string
  default     = "aston-ml-dsa65-nonces-staging"
}
