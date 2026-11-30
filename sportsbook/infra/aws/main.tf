# אורבט — פריסה ל-AWS: ECS Fargate (API + שירות קליטה נפרד וקבוע), RDS PostgreSQL, ALB עם HTTPS לשני הדומיינים,
# Route 53, ACM, Secrets Manager, CloudWatch (לוגים, מדדים והתראות), גיבויים עם שחזור לנקודת זמן.
# הרצה: terraform init && terraform apply -var-file=prod.tfvars   (ראו example.tfvars)

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.60" }
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { Project = "orbet", Environment = var.environment } }
}

locals {
  name        = "orbet-${var.environment}"
  admin_host  = "admin.${var.domain}"
  azs         = slice(data.aws_availability_zones.available.names, 0, 2)
  image       = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
}

data "aws_availability_zones" "available" { state = "available" }
data "aws_caller_identity" "me" {}

# ---------------- רשת ----------------
resource "aws_vpc" "main" {
  cidr_block           = "10.40.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}
resource "aws_internet_gateway" "igw" { vpc_id = aws_vpc.main.id }

resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
  availability_zone       = local.azs[count.index]
  map_public_ip_on_launch = true
  tags                    = { Name = "${local.name}-public-${count.index}" }
}
resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index + 10)
  availability_zone = local.azs[count.index]
  tags              = { Name = "${local.name}-private-${count.index}" }
}
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
}
resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}
# NAT עם כתובת קבועה — Sportradar עשויה לדרוש רישום IP יוצא קבוע (whitelist)
resource "aws_eip" "nat" { domain = "vpc" }
resource "aws_nat_gateway" "nat" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
}
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.nat.id
  }
}
resource "aws_route_table_association" "private" {
  count          = 2
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}

# ---------------- קבוצות אבטחה ----------------
resource "aws_security_group" "alb" {
  name   = "${local.name}-alb"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_security_group" "app" {
  name   = "${local.name}-app"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_security_group" "db" {
  name   = "${local.name}-db"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }
}

# ---------------- מסד נתונים: RDS PostgreSQL ----------------
resource "aws_db_subnet_group" "db" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}
resource "aws_db_parameter_group" "pg" {
  name   = "${local.name}-pg16"
  family = "postgres16"
  parameter {
    name  = "log_min_duration_statement"
    value = "500"
  }
}
resource "aws_db_instance" "db" {
  identifier                   = local.name
  engine                       = "postgres"
  engine_version               = "16"
  instance_class               = var.db_instance_class
  allocated_storage            = var.db_storage_gb
  max_allocated_storage        = var.db_storage_gb * 4
  storage_type                 = "gp3"
  storage_encrypted            = true
  db_name                      = "orbet"
  username                     = "orbet"
  manage_master_user_password  = true # הסיסמה נשמרת ומתחלפת ב-Secrets Manager
  multi_az                     = var.db_multi_az
  db_subnet_group_name         = aws_db_subnet_group.db.name
  vpc_security_group_ids       = [aws_security_group.db.id]
  parameter_group_name         = aws_db_parameter_group.pg.name
  backup_retention_period      = var.db_backup_days # גיבוי יומי + שחזור לכל נקודת זמן בתקופה
  backup_window                = "01:00-02:00"
  maintenance_window           = "Mon:02:30-Mon:03:30"
  copy_tags_to_snapshot        = true
  deletion_protection          = true
  skip_final_snapshot          = false
  final_snapshot_identifier    = "${local.name}-final"
  performance_insights_enabled = true
  auto_minor_version_upgrade   = true
}

# ---------------- סודות (מפתחות הספק נשמרים בשרת בלבד) ----------------
resource "aws_secretsmanager_secret" "app" { name = "${local.name}/app" }
# הערכים מוזנים ידנית בקונסולה / CLI — לא נשמרים ב-Terraform:
# { "OWNER_PASSWORD": "...", "SR_UOF_TOKEN": "...", "SR_UOF_BOOKMAKER_ID": "...", "SR_LD_USER": "...", "SR_LD_PASS": "..." }

# ---------------- קונטיינרים ----------------
resource "aws_ecr_repository" "app" {
  name                 = local.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}
resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}
resource "aws_cloudwatch_log_group" "api" {
  name              = "/orbet/${var.environment}/api"
  retention_in_days = 30
}
resource "aws_cloudwatch_log_group" "ingest" {
  name              = "/orbet/${var.environment}/ingest"
  retention_in_days = 30
}

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}
resource "aws_iam_role" "exec" {
  name               = "${local.name}-exec"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy_attachment" "exec" {
  role       = aws_iam_role.exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "exec_secrets" {
  role = aws_iam_role.exec.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.app.arn, aws_db_instance.db.master_user_secret[0].secret_arn] }]
  })
}
resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

locals {
  db_secret = aws_db_instance.db.master_user_secret[0].secret_arn
  common_env = [
    { name = "APP_MODE", value = var.app_mode },
    { name = "PLAYER_HOST", value = var.domain },
    { name = "ADMIN_HOST", value = local.admin_host },
    { name = "COOKIE_SECURE", value = "1" },
    { name = "PGHOST", value = aws_db_instance.db.address },
    { name = "PGDATABASE", value = "orbet" },
    { name = "PGSSLMODE", value = "require" },
    { name = "LIVE_DATA_PROVIDER", value = var.live_data_provider },
    { name = "ODDS_PROVIDER", value = var.odds_provider },
    { name = "SR_UOF_HOST", value = var.sr_uof_host },
    { name = "SR_UOF_API_HOST", value = var.sr_uof_api_host },
    { name = "SR_LD_HOST", value = var.sr_ld_host },
  ]
  common_secrets = [
    { name = "PGUSER", valueFrom = "${local.db_secret}:username::" },
    { name = "PGPASSWORD", valueFrom = "${local.db_secret}:password::" },
    { name = "OWNER_PASSWORD", valueFrom = "${aws_secretsmanager_secret.app.arn}:OWNER_PASSWORD::" },
  ]
  sr_secrets = [
    { name = "SR_UOF_TOKEN", valueFrom = "${aws_secretsmanager_secret.app.arn}:SR_UOF_TOKEN::" },
    { name = "SR_UOF_BOOKMAKER_ID", valueFrom = "${aws_secretsmanager_secret.app.arn}:SR_UOF_BOOKMAKER_ID::" },
    { name = "SR_LD_USER", valueFrom = "${aws_secretsmanager_secret.app.arn}:SR_LD_USER::" },
    { name = "SR_LD_PASS", valueFrom = "${aws_secretsmanager_secret.app.arn}:SR_LD_PASS::" },
  ]
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.exec.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name         = "api"
    image        = local.image
    command      = ["node", "src/api/server.js"]
    essential    = true
    portMappings = [{ containerPort = 8080, protocol = "tcp" }]
    environment  = concat(local.common_env, [{ name = "PORT", value = "8080" }])
    secrets      = local.common_secrets
    healthCheck  = { command = ["CMD-SHELL", "wget -qO- http://localhost:8080/healthz || exit 1"], interval = 15, timeout = 5, retries = 3 }
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.api.name, awslogs-region = var.region, awslogs-stream-prefix = "api" } }
  }])
}

resource "aws_ecs_task_definition" "ingest" {
  family                   = "${local.name}-ingest"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.ingest_cpu
  memory                   = var.ingest_memory
  execution_role_arn       = aws_iam_role.exec.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name        = "ingest"
    image       = local.image
    command     = ["node", "src/ingest/service.js"]
    essential   = true
    environment = concat(local.common_env, [{ name = "INGEST_HEALTH_PORT", value = "8090" }])
    secrets     = concat(local.common_secrets, var.odds_provider == "sportradar" ? local.sr_secrets : [])
    healthCheck = { command = ["CMD-SHELL", "wget -qO- http://localhost:8090/ || exit 1"], interval = 20, timeout = 5, retries = 3, startPeriod = 60 }
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.ingest.name, awslogs-region = var.region, awslogs-stream-prefix = "ingest" } }
  }])
}

# ---------------- איזון עומסים, HTTPS ודומיינים ----------------
resource "aws_lb" "main" {
  name               = local.name
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id
  idle_timeout       = 120 # חיבורי WebSocket ארוכים
  drop_invalid_header_fields = true
}
resource "aws_lb_target_group" "api" {
  name                 = "${local.name}-api"
  port                 = 8080
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = aws_vpc.main.id
  deregistration_delay = 30
  health_check {
    path    = "/healthz"
    matcher = "200"
  }
}

data "aws_route53_zone" "zone" {
  count = var.create_dns_zone ? 0 : 1
  name  = var.domain
}
resource "aws_route53_zone" "zone" {
  count = var.create_dns_zone ? 1 : 0
  name  = var.domain
}
locals { zone_id = var.create_dns_zone ? aws_route53_zone.zone[0].zone_id : data.aws_route53_zone.zone[0].zone_id }

resource "aws_acm_certificate" "cert" {
  domain_name               = var.domain
  subject_alternative_names = [local.admin_host, "www.${var.domain}"]
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "cert" {
  for_each = { for o in aws_acm_certificate.cert.domain_validation_options : o.domain_name => o }
  zone_id  = local.zone_id
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 300
}
resource "aws_acm_certificate_validation" "cert" {
  certificate_arn         = aws_acm_certificate.cert.arn
  validation_record_fqdns = [for r in aws_route53_record.cert : r.fqdn]
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.cert.certificate_arn
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "not found"
      status_code  = "404"
    }
  }
}
# שני הדומיינים — אותו שירות; האפליקציה מפרידה לפי Host (שחקנים / ניהול)
resource "aws_lb_listener_rule" "hosts" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
  condition {
    host_header { values = [var.domain, "www.${var.domain}", local.admin_host] }
  }
}

resource "aws_route53_record" "apex" {
  zone_id = local.zone_id
  name    = var.domain
  type    = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = true
  }
}
resource "aws_route53_record" "www" {
  zone_id = local.zone_id
  name    = "www.${var.domain}"
  type    = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = true
  }
}
resource "aws_route53_record" "admin" {
  zone_id = local.zone_id
  name    = local.admin_host
  type    = "A"
  alias {
    name                   = aws_lb.main.dns_name
    zone_id                = aws_lb.main.zone_id
    evaluate_target_health = true
  }
}

# ---------------- שירותי ECS ----------------
resource "aws_ecs_service" "api" {
  name                              = "api"
  cluster                           = aws_ecs_cluster.main.id
  task_definition                   = aws_ecs_task_definition.api.arn
  desired_count                     = var.api_min_tasks
  launch_type                       = "FARGATE"
  health_check_grace_period_seconds = 30
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8080
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  lifecycle { ignore_changes = [desired_count] }
  depends_on = [aws_lb_listener.https]
}

# שירות הקליטה: קבוע, לא תלוי במשתמשים. מופע פעיל אחד (נעילת מנהיג במסד); בעדכון גרסה — עוצר ואז מפעיל
resource "aws_ecs_service" "ingest" {
  name                               = "ingest"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.ingest.arn
  desired_count                      = 1
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
}

# הרחבה אוטומטית של ה-API בעומס (משחק גדול)
resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_min_tasks
  max_capacity       = var.api_max_tasks
}
resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${local.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value       = 50
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}

# ---------------- ניטור והתראות ----------------
resource "aws_sns_topic" "alerts" { name = "${local.name}-alerts" }
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# עיכוב בעדכונים / ניתוק לכל חיבור בנפרד
resource "aws_cloudwatch_metric_alarm" "feed_lag" {
  for_each            = toset(["live_data", "odds"])
  alarm_name          = "${local.name}-feed-lag-${each.key}"
  alarm_description   = "חיבור ${each.key}: לא התקבלו הודעות מעל ${var.feed_lag_alarm_seconds} שניות"
  namespace           = "Orbet/Ingest"
  metric_name         = "FeedLagSeconds"
  dimensions          = { Feed = each.key }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = var.feed_lag_alarm_seconds
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "breaching" # אם שירות הקליטה לא מדווח — זו בעיה
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "feed_state" {
  for_each            = toset(["live_data", "odds"])
  alarm_name          = "${local.name}-feed-down-${each.key}"
  alarm_description   = "חיבור ${each.key} במצב מתעכב/מנותק"
  namespace           = "Orbet/Ingest"
  metric_name         = "FeedState"
  dimensions          = { Feed = each.key }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 2
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "ingest_running" {
  alarm_name          = "${local.name}-ingest-not-running"
  namespace           = "ECS/ContainerInsights"
  metric_name         = "RunningTaskCount"
  dimensions          = { ClusterName = aws_ecs_cluster.main.name, ServiceName = aws_ecs_service.ingest.name }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "api_cpu" {
  alarm_name          = "${local.name}-api-cpu-high"
  namespace           = "AWS/ECS"
  metric_name         = "CPUUtilization"
  dimensions          = { ClusterName = aws_ecs_cluster.main.name, ServiceName = aws_ecs_service.api.name }
  statistic           = "Average"
  period              = 60
  evaluation_periods  = 5
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "${local.name}-5xx"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  dimensions          = { LoadBalancer = aws_lb.main.arn_suffix }
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 20
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "db_cpu" {
  alarm_name          = "${local.name}-db-cpu"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.db.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 2
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "db_storage" {
  alarm_name          = "${local.name}-db-storage"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.db.identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5368709120
  comparison_operator = "LessThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = local.name
  dashboard_body = jsonencode({
    widgets = [
      { type = "metric", width = 12, height = 6, properties = { title = "עיכוב חיבורים (שניות)", region = var.region, metrics = [["Orbet/Ingest", "FeedLagSeconds", "Feed", "live_data"], ["Orbet/Ingest", "FeedLagSeconds", "Feed", "odds"]], stat = "Maximum", period = 60 } },
      { type = "metric", width = 12, height = 6, properties = { title = "CPU — API / קליטה", region = var.region, metrics = [["AWS/ECS", "CPUUtilization", "ClusterName", aws_ecs_cluster.main.name, "ServiceName", "api"], ["AWS/ECS", "CPUUtilization", "ClusterName", aws_ecs_cluster.main.name, "ServiceName", "ingest"]], stat = "Average", period = 60 } },
      { type = "metric", width = 12, height = 6, properties = { title = "בקשות ושגיאות", region = var.region, metrics = [["AWS/ApplicationELB", "RequestCount", "LoadBalancer", aws_lb.main.arn_suffix], ["AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "LoadBalancer", aws_lb.main.arn_suffix]], stat = "Sum", period = 60 } },
      { type = "metric", width = 12, height = 6, properties = { title = "מסד נתונים", region = var.region, metrics = [["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.db.identifier], ["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", aws_db_instance.db.identifier]], stat = "Average", period = 60 } },
    ]
  })
}
