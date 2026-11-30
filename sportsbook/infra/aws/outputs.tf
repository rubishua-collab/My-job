output "player_url" { value = "https://${var.domain}" }
output "admin_url" { value = "https://${local.admin_host}" }
output "cloudfront_domain" { value = aws_cloudfront_distribution.main.domain_name }
output "primary_nat_ips" {
  description = "כתובות IP יוצאות קבועות (לרישום אצל ספקי הנתונים)"
  value       = module.primary.nat_ips
}
output "dr_nat_ips" { value = module.dr.nat_ips }
output "name_servers" { value = var.create_dns_zone ? aws_route53_zone.zone[0].name_servers : [] }
output "app_secret_arn" { value = aws_secretsmanager_secret.app.arn }
output "global_cluster" { value = aws_rds_global_cluster.main.id }
