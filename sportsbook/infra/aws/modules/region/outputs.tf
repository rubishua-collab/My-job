output "alb_dns" { value = aws_lb.main.dns_name }
output "alb_zone_id" { value = aws_lb.main.zone_id }
output "db_subnet_group" { value = aws_db_subnet_group.db.name }
output "db_sg" { value = aws_security_group.db.id }
output "nat_ips" { value = aws_eip.nat[*].public_ip }
output "cluster" { value = aws_ecs_cluster.main.name }
