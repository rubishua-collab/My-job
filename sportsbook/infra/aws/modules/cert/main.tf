# תעודת ACM עם אימות DNS (לכל אזור בנפרד, ו-us-east-1 עבור CloudFront)
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", configuration_aliases = [aws] }
  }
}
variable "domain" { type = string }
variable "names" { type = list(string) }
variable "zone_id" { type = string }

resource "aws_acm_certificate" "c" {
  domain_name               = var.names[0]
  subject_alternative_names = slice(var.names, 1, length(var.names))
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "v" {
  for_each        = { for o in aws_acm_certificate.c.domain_validation_options : o.domain_name => o }
  zone_id         = var.zone_id
  name            = each.value.resource_record_name
  type            = each.value.resource_record_type
  records         = [each.value.resource_record_value]
  ttl             = 300
  allow_overwrite = true # שלוש תעודות לאותם שמות — רשומות אימות זהות
}
resource "aws_acm_certificate_validation" "c" {
  certificate_arn         = aws_acm_certificate.c.arn
  validation_record_fqdns = [for r in aws_route53_record.v : r.fqdn]
}
output "arn" { value = aws_acm_certificate_validation.c.certificate_arn }
