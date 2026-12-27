terraform {
  required_version = ">= 1.9"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  # The state file is kept on your computer. Never upload it.
  # Teams should store it in a private S3 bucket instead.
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = var.name }
  }
}
