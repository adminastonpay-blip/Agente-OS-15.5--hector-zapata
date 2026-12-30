terraform {
  required_version = ">= 1.9.0, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      Project     = "ASTON-OS-15.5"
      Component   = "ML-DSA-65-Signer"
      Environment = "staging"
      ManagedBy   = "Terraform"
    }
  }
}
