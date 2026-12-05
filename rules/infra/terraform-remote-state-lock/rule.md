---
id: infra/terraform-remote-state-lock
title: "Shared Terraform state lives in a remote backend that supports locking."
severity: high
applies: "*.tf"
review-only: "The bad case is a missing `backend` block, which no line shows."
skill: review
source: "Terraform docs, state locking"
url: https://developer.hashicorp.com/terraform/language/state/locking
since: 0.3.0
---

## Why

Local state on one laptop gets lost or out of date, and two `apply` runs at once on unlocked state corrupt it.

## Fix

Configure a backend with locking (HCP Terraform, S3 with `use_lockfile = true`, `gcs`, `azurerm`) and never pass `-lock=false` in CI.

## Examples

```hcl
# bad: no backend block, state in terraform.tfstate on disk
# good
terraform {
  backend "s3" {
    bucket       = "acme-tf-state"
    key          = "prod/network.tfstate"
    region       = "eu-central-1"
    use_lockfile = true
  }
}
```
