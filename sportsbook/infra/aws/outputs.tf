output "player_url" { value = "https://${var.domain}" }
output "admin_url" { value = "https://${local.admin_host}" }
output "ecr_repository" { value = aws_ecr_repository.app.repository_url }
output "nat_egress_ip" {
  description = "כתובת ה-IP היוצאת הקבועה — לרישום אצל Sportradar אם נדרש"
  value       = aws_eip.nat.public_ip
}
output "name_servers" {
  description = "אם נוצר Hosted Zone חדש — להגדיר את השרתים האלה אצל רשם הדומיין"
  value       = var.create_dns_zone ? aws_route53_zone.zone[0].name_servers : []
}
output "app_secret_arn" { value = aws_secretsmanager_secret.app.arn }
output "db_endpoint" { value = aws_db_instance.db.address }
