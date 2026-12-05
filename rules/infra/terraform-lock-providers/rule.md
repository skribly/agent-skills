---
id: infra/terraform-lock-providers
title: "Provider versions are constrained in `required_providers` and `.terraform.lock.hcl` is committed."
severity: medium
applies: "*.tf, .terraform.lock.hcl"
review-only: "The bad case is a missing constraint or an ignored lock file, which no line shows."
skill: review
source: "Terraform docs, dependency lock file"
url: https://developer.hashicorp.com/terraform/language/files/dependency-lock
since: 0.3.0
---

## Why

Without a constraint and the lock file each `init` may pick a newer provider, and a plan that passed in review applies with different code.

## Fix

Set `version = "~> 6.0"` for each provider, commit the lock file, and upgrade on purpose with `terraform init -upgrade`.

## Examples

```hcl
# bad
provider "aws" {}
# good
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}
```
