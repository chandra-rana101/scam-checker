output "website" {
  value = "https://${var.domain == "" ? aws_cloudfront_distribution.main.domain_name : var.domain}"
}

output "dns_target" {
  description = "If you use your own domain, point a CNAME record here"
  value       = aws_cloudfront_distribution.main.domain_name
}
