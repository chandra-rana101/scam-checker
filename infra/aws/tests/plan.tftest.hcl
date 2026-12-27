# Uses a pretend AWS, so it needs no account and creates nothing.
mock_provider "aws" {
  override_data {
    target = data.aws_availability_zones.available
    values = { names = ["us-east-1a", "us-east-1b"] }
  }
}

variables {
  region      = "us-east-1"
  image       = "ghcr.io/example/scam-checker:v1.0.0"
  alert_email = "you@example.com"
}

run "without_ai" {
  command = plan
  assert {
    condition     = length(aws_iam_role_policy.one_model) == 0
    error_message = "The app must have no AI permission when AI is off."
  }
  assert {
    condition     = aws_lb.main.internal
    error_message = "The load balancer must not be public."
  }
}

run "with_ai" {
  command = plan
  variables { ai_model_id = "openai.gpt-oss-120b-1:0" }
  assert {
    condition     = jsondecode(aws_iam_role_policy.one_model[0].policy).Statement[0].Resource == "arn:aws:bedrock:us-east-1::foundation-model/openai.gpt-oss-120b-1:0"
    error_message = "The app may use only the chosen model."
  }
}

run "with_domain" {
  command = plan
  variables {
    domain          = "check.example.com"
    certificate_arn = "arn:aws:acm:us-east-1:111111111111:certificate/example"
  }
  assert {
    condition     = output.website == "https://check.example.com"
    error_message = "The website address must use the domain."
  }
}

run "domain_needs_a_certificate" {
  command = plan
  variables { domain = "check.example.com" }
  expect_failures = [var.certificate_arn]
}
