# אזור אחד (ראשי או גיבוי): רשת על 3 אזורי זמינות, ALB, אשכול ECS עם שירות API ושירות קליטה, לוגים והתראות.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", configuration_aliases = [aws] }
  }
}

data "aws_availability_zones" "available" { state = "available" }

locals {
  azs   = slice(data.aws_availability_zones.available.names, 0, 3)
  name  = "orbet-${var.environment}-${var.role}"
  image = var.image
}

# ---------------- רשת: 3 אזורי זמינות, NAT בכל אזור ----------------
resource "aws_vpc" "main" {
  cidr_block           = var.cidr
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}
resource "aws_internet_gateway" "igw" { vpc_id = aws_vpc.main.id }
resource "aws_subnet" "public" {
  count                   = 3
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(var.cidr, 8, count.index)
  availability_zone       = local.azs[count.index]
  map_public_ip_on_launch = true
  tags                    = { Name = "${local.name}-public-${count.index}" }
}
resource "aws_subnet" "private" {
  count             = 3
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.cidr, 8, count.index + 10)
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
  count          = 3
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}
resource "aws_eip" "nat" {
  count  = 3
  domain = "vpc"
}
resource "aws_nat_gateway" "nat" {
  count         = 3
  allocation_id = aws_eip.nat[count.index].id
  subnet_id     = aws_subnet.public[count.index].id
}
resource "aws_route_table" "private" {
  count  = 3
  vpc_id = aws_vpc.main.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.nat[count.index].id
  }
}
resource "aws_route_table_association" "private" {
  count          = 3
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private[count.index].id
}

# ---------------- קבוצות אבטחה ----------------
data "aws_ec2_managed_prefix_list" "cloudfront" { name = "com.amazonaws.global.cloudfront.origin-facing" }
resource "aws_security_group" "alb" {
  name   = "${local.name}-alb"
  vpc_id = aws_vpc.main.id
  # ה-ALB מקבל תעבורה רק מ-CloudFront (שמאחוריו WAF והגנת עומסים)
  ingress {
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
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
resource "aws_db_subnet_group" "db" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

# ---------------- ALB ----------------
resource "aws_lb" "main" {
  name                       = local.name
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = aws_subnet.public[*].id
  idle_timeout               = 120
  drop_invalid_header_fields = true
  enable_deletion_protection = true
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
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.alb_certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

# ---------------- ECS ----------------
resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}
resource "aws_cloudwatch_log_group" "api" {
  name              = "/orbet/${var.environment}/${var.role}/api"
  retention_in_days = 90
  kms_key_id        = var.kms_key_arn
}
resource "aws_cloudwatch_log_group" "ingest" {
  name              = "/orbet/${var.environment}/${var.role}/ingest"
  retention_in_days = 90
  kms_key_id        = var.kms_key_arn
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
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue", "kms:Decrypt"], Resource = [var.app_secret_arn, var.db_secret_arn, var.kms_key_arn] }]
  })
}
resource "aws_iam_role" "task" {
  name               = "${local.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

locals {
  env = [
    { name = "APP_MODE", value = var.app_mode },
    { name = "REGION", value = var.region_name },
    { name = "PLAYER_HOST", value = var.domain },
    { name = "ADMIN_HOST", value = "admin.${var.domain}" },
    { name = "COOKIE_SECURE", value = "1" },
    { name = "PGHOST", value = var.db_endpoint },
    { name = "PGDATABASE", value = "orbet" },
    { name = "PGSSLMODE", value = "require" },
    { name = "LIVE_DATA_PROVIDER", value = var.live_data_provider },
    { name = "ODDS_PROVIDER", value = var.odds_provider },
    { name = "SR_UOF_HOST", value = var.sr_uof_host },
    { name = "SR_UOF_API_HOST", value = var.sr_uof_api_host },
    { name = "SR_LD_HOST", value = var.sr_ld_host },
  ]
  secrets = concat([
    { name = "PGUSER", valueFrom = "${var.db_secret_arn}:username::" },
    { name = "PGPASSWORD", valueFrom = "${var.db_secret_arn}:password::" },
    { name = "OWNER_PASSWORD", valueFrom = "${var.app_secret_arn}:OWNER_PASSWORD::" },
    ], var.odds_provider == "sportradar" ? [
    { name = "SR_UOF_TOKEN", valueFrom = "${var.app_secret_arn}:SR_UOF_TOKEN::" },
    { name = "SR_UOF_BOOKMAKER_ID", valueFrom = "${var.app_secret_arn}:SR_UOF_BOOKMAKER_ID::" },
    { name = "SR_LD_USER", valueFrom = "${var.app_secret_arn}:SR_LD_USER::" },
    { name = "SR_LD_PASS", valueFrom = "${var.app_secret_arn}:SR_LD_PASS::" },
  ] : [])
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
    name = "api", image = local.image, command = ["node", "src/api/server.js"], essential = true
    portMappings     = [{ containerPort = 8080, protocol = "tcp" }]
    environment      = concat(local.env, [{ name = "PORT", value = "8080" }])
    secrets          = local.secrets
    healthCheck      = { command = ["CMD-SHELL", "wget -qO- http://localhost:8080/healthz || exit 1"], interval = 15, timeout = 5, retries = 3 }
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.api.name, awslogs-region = var.region_name, awslogs-stream-prefix = "api" } }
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
    name = "ingest", image = local.image, command = ["node", "src/ingest/service.js"], essential = true
    environment      = concat(local.env, [{ name = "INGEST_HEALTH_PORT", value = "8090" }])
    secrets          = local.secrets
    healthCheck      = { command = ["CMD-SHELL", "wget -qO- http://localhost:8090/ || exit 1"], interval = 20, timeout = 5, retries = 3, startPeriod = 60 }
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.ingest.name, awslogs-region = var.region_name, awslogs-stream-prefix = "ingest" } }
  }])
}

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
}
# שירות הקליטה: שני מופעים בשני אזורי זמינות — אחד פעיל (נעילת מנהיג במסד) והשני ממתין כגיבוי חם
resource "aws_ecs_service" "ingest" {
  name                               = "ingest"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.ingest.arn
  desired_count                      = var.ingest_tasks
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 50
  deployment_maximum_percent         = 100
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
}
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
    target_value       = 45
    scale_in_cooldown  = 300
    scale_out_cooldown = 45
    predefined_metric_specification { predefined_metric_type = "ECSServiceAverageCPUUtilization" }
  }
}

# ---------------- התראות 24/7 ----------------
resource "aws_sns_topic" "alerts" {
  name              = "${local.name}-alerts"
  kms_master_key_id = var.kms_key_arn
}
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
resource "aws_cloudwatch_metric_alarm" "feed_lag" {
  for_each            = var.role == "primary" ? toset(["live_data", "odds"]) : toset([])
  alarm_name          = "${local.name}-feed-lag-${each.key}"
  namespace           = "Orbet/Ingest"
  metric_name         = "FeedLagSeconds"
  dimensions          = { Feed = each.key }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 1
  threshold           = var.feed_lag_alarm_seconds
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
resource "aws_cloudwatch_metric_alarm" "feed_state" {
  for_each            = var.role == "primary" ? toset(["live_data", "odds"]) : toset([])
  alarm_name          = "${local.name}-feed-down-${each.key}"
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
}
# סטיית שעון בשרתים — פוגעת בבדיקת הזמנים
resource "aws_cloudwatch_metric_alarm" "clock_skew" {
  alarm_name          = "${local.name}-clock-skew"
  namespace           = "Orbet/Clock"
  metric_name         = "ClockSkewMs"
  dimensions          = { Host = "ingest" }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 100
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = var.role == "primary" ? "breaching" : "notBreaching"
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
resource "aws_cloudwatch_metric_alarm" "api_cpu" {
  alarm_name          = "${local.name}-api-cpu"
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
