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
variable "enable_lambda_permissions" {
  description = "Enable only after both Lambda functions have been deployed securely."
  type        = bool
  default     = false
}
variable "nonce_table_name" {
  description = "DynamoDB replay-tombstone table name."
  type        = string
  default     = "aston-ml-dsa65-nonces-staging"
}
