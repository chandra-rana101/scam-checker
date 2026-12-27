variable "region" {
  description = "AWS region, for example us-east-1"
  type        = string
}

variable "image" {
  description = "Public Docker image, for example ghcr.io/you/scam-checker:v1.0.0"
  type        = string
}

variable "alert_email" {
  description = "Gets problem and cost emails. You must confirm the first email from AWS."
  type        = string
}

variable "name" {
  description = "Used in the names of everything that is created"
  type        = string
  default     = "scam-checker"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}[a-z0-9]$", var.name))
    error_message = "Use 3 to 22 small letters, numbers or dashes."
  }
}

variable "ai_model_id" {
  description = "Bedrock model that exists in your region. Leave empty to run without AI."
  type        = string
  default     = ""
}

variable "ai_daily_limit" {
  description = "AI checks a day for everyone together"
  type        = number
  default     = 100
}

variable "ai_visitor_limit" {
  description = "AI checks a day for each visitor. 0 turns this off."
  type        = number
  default     = 10
}

variable "monthly_budget_usd" {
  description = "AWS emails you near this amount. It does NOT stop the spending."
  type        = number
  default     = 50
}

variable "domain" {
  description = "Optional, for example check.example.com"
  type        = string
  default     = ""
}

variable "certificate_arn" {
  description = "Certificate for the domain. It must be created in us-east-1."
  type        = string
  default     = ""
  validation {
    condition     = (var.certificate_arn == "") == (var.domain == "")
    error_message = "Fill in both domain and certificate_arn, or neither."
  }
  validation {
    condition     = var.certificate_arn == "" || startswith(var.certificate_arn, "arn:aws:acm:us-east-1:")
    error_message = "CloudFront only accepts certificates from us-east-1."
  }
}
