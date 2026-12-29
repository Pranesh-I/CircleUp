terraform {
  required_version = ">= 1.9"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

# The state file stays on Pranesh's laptop and out of Git.
provider "aws" {
  region = "ap-south-1"
  default_tags {
    tags = { Project = "CircleUp", ManagedBy = "terraform" }
  }
}
