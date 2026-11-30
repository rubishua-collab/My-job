# אורבט — פריסת ייצור עולמית על AWS
# • אזור ראשי על 3 אזורי זמינות + אזור גאוגרפי נוסף לגיבוי והתאוששות (warm standby)
# • Aurora PostgreSQL Global Database: כותב אחד בכל רגע (האזור המשני לקריאה בלבד עד קידום) + שכבת סמכות באפליקציה (region_authority)
# • CloudFront (הפצה עולמית, WebSocket) + AWS WAF + אופציה ל-Shield Advanced, הצפנה ב-KMS, סודות משוכפלים, גיבויים חוצי אזור
# הרצה: terraform init && terraform plan -var-file=prod.tfvars   — ראו docs/DEPLOY_AWS.md

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.60" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { Project = "orbet", Environment = var.environment } }
}
provider "aws" {
  alias  = "dr"
  region = var.dr_region
  default_tags { tags = { Project = "orbet", Environment = var.environment, Role = "dr" } }
}
# CloudFront ו-WAF גלובליים מנוהלים מ-us-east-1
provider "aws" {
  alias  = "global"
  region = "us-east-1"
  default_tags { tags = { Project = "orbet", Environment = var.environment } }
}

locals {
  name        = "orbet-${var.environment}"
  admin_host  = "admin.${var.domain}"
  origin_host = "origin.${var.domain}"
  hosts       = [var.domain, "www.${var.domain}", local.admin_host]
}

# ---------------- הצפנה ----------------
resource "aws_kms_key" "primary" {
  description         = "${local.name} primary"
  enable_key_rotation = true
  multi_region        = true
}
resource "aws_kms_replica_key" "dr" {
  provider        = aws.dr
  description     = "${local.name} dr replica"
  primary_key_arn = aws_kms_key.primary.arn
}

# ---------------- סודות: נשמרים בשרת בלבד, משוכפלים לאזור הגיבוי ----------------
resource "aws_secretsmanager_secret" "app" {
  name       = "${local.name}/app"
  kms_key_id = aws_kms_key.primary.arn
  replica {
    region     = var.dr_region
    kms_key_id = aws_kms_replica_key.dr.arn
  }
}
# הערכים מוזנים ידנית (לא ב-Terraform): OWNER_PASSWORD, SR_UOF_TOKEN, SR_UOF_BOOKMAKER_ID, SR_LD_USER, SR_LD_PASS
resource "aws_secretsmanager_secret" "db" {
  name       = "${local.name}/db"
  kms_key_id = aws_kms_key.primary.arn
  replica {
    region     = var.dr_region
    kms_key_id = aws_kms_replica_key.dr.arn
  }
}
resource "random_password" "db" {
  length  = 32
  special = false
}
resource "aws_secretsmanager_secret_version" "db" {
  secret_id     = aws_secretsmanager_secret.db.id
  secret_string = jsonencode({ username = "orbet", password = random_password.db.result })
}

# ---------------- מאגר תמונות עם שכפול לאזור הגיבוי ----------------
resource "aws_ecr_replication_configuration" "repl" {
  replication_configuration {
    rule {
      destination {
        region      = var.dr_region
        registry_id = data.aws_caller_identity.me.account_id
      }
    }
  }
}
data "aws_caller_identity" "me" {}

# ---------------- DNS ותעודות ----------------
resource "aws_route53_zone" "zone" {
  count = var.create_dns_zone ? 1 : 0
  name  = var.domain
}
data "aws_route53_zone" "zone" {
  count = var.create_dns_zone ? 0 : 1
  name  = var.domain
}
locals { zone_id = var.create_dns_zone ? aws_route53_zone.zone[0].zone_id : data.aws_route53_zone.zone[0].zone_id }

module "cert_primary" {
  source  = "./modules/cert"
  domain  = var.domain
  names   = concat(local.hosts, [local.origin_host])
  zone_id = local.zone_id
}
module "cert_dr" {
  source    = "./modules/cert"
  providers = { aws = aws.dr }
  domain    = var.domain
  names     = concat(local.hosts, [local.origin_host])
  zone_id   = local.zone_id
}
module "cert_cf" {
  source    = "./modules/cert"
  providers = { aws = aws.global }
  domain    = var.domain
  names     = local.hosts
  zone_id   = local.zone_id
}

# ---------------- אזורים ----------------
module "primary" {
  source                 = "./modules/region"
  role                   = "primary"
  region_name            = var.region
  environment            = var.environment
  cidr                   = "10.40.0.0/16"
  domain                 = var.domain
  image                  = "${var.ecr_repository_url}:${var.image_tag}"
  app_mode               = var.app_mode
  alb_certificate_arn    = module.cert_primary.arn
  kms_key_arn            = aws_kms_key.primary.arn
  app_secret_arn         = aws_secretsmanager_secret.app.arn
  db_secret_arn          = aws_secretsmanager_secret.db.arn
  db_endpoint            = aws_rds_cluster.primary.endpoint
  alert_email            = var.alert_email
  live_data_provider     = var.live_data_provider
  odds_provider          = var.odds_provider
  sr_uof_host            = var.sr_uof_host
  sr_uof_api_host        = var.sr_uof_api_host
  sr_ld_host             = var.sr_ld_host
  api_cpu                = var.api_cpu
  api_memory             = var.api_memory
  api_min_tasks          = var.api_min_tasks
  api_max_tasks          = var.api_max_tasks
  ingest_cpu             = var.ingest_cpu
  ingest_memory          = var.ingest_memory
  ingest_tasks           = 2
  feed_lag_alarm_seconds = var.feed_lag_alarm_seconds
}

# אזור גיבוי: מוכן ופועל במינימום (API אחד, ללא קליטה). בזמן מעבר — מגדילים, מקדמים את המסד ומעבירים סמכות.
module "dr" {
  source                 = "./modules/region"
  providers              = { aws = aws.dr }
  role                   = "dr"
  region_name            = var.dr_region
  environment            = var.environment
  cidr                   = "10.50.0.0/16"
  domain                 = var.domain
  image                  = "${var.ecr_repository_url_dr}:${var.image_tag}"
  app_mode               = var.app_mode
  alb_certificate_arn    = module.cert_dr.arn
  kms_key_arn            = aws_kms_replica_key.dr.arn
  app_secret_arn         = replace(aws_secretsmanager_secret.app.arn, var.region, var.dr_region)
  db_secret_arn          = replace(aws_secretsmanager_secret.db.arn, var.region, var.dr_region)
  db_endpoint            = aws_rds_cluster.dr.endpoint
  alert_email            = var.alert_email
  live_data_provider     = var.live_data_provider
  odds_provider          = var.odds_provider
  sr_uof_host            = var.sr_uof_host
  sr_uof_api_host        = var.sr_uof_api_host
  sr_ld_host             = var.sr_ld_host
  api_cpu                = var.api_cpu
  api_memory             = var.api_memory
  api_min_tasks          = 1
  api_max_tasks          = var.api_max_tasks
  ingest_cpu             = var.ingest_cpu
  ingest_memory          = var.ingest_memory
  ingest_tasks           = 0
  feed_lag_alarm_seconds = var.feed_lag_alarm_seconds
}

# ---------------- מסד נתונים: Aurora PostgreSQL Global Database ----------------
resource "aws_rds_global_cluster" "main" {
  global_cluster_identifier = local.name
  engine                    = "aurora-postgresql"
  engine_version            = var.aurora_version
  database_name             = "orbet"
  storage_encrypted         = true
  deletion_protection       = true
}
resource "aws_rds_cluster" "primary" {
  cluster_identifier              = "${local.name}-primary"
  global_cluster_identifier       = aws_rds_global_cluster.main.id
  engine                          = aws_rds_global_cluster.main.engine
  engine_version                  = aws_rds_global_cluster.main.engine_version
  master_username                 = "orbet"
  master_password                 = random_password.db.result
  db_subnet_group_name            = module.primary.db_subnet_group
  vpc_security_group_ids          = [module.primary.db_sg]
  kms_key_id                      = aws_kms_key.primary.arn
  storage_encrypted               = true
  backup_retention_period         = 35 # שחזור לכל שנייה ב-35 הימים האחרונים
  preferred_backup_window         = "01:00-02:00"
  copy_tags_to_snapshot           = true
  deletion_protection             = true
  skip_final_snapshot             = false
  final_snapshot_identifier       = "${local.name}-final"
  enabled_cloudwatch_logs_exports = ["postgresql"]
}
# כותב + קורא בשני אזורי זמינות שונים (מעבר אוטומטי תוך כדקה בנפילת אזור זמינות)
resource "aws_rds_cluster_instance" "primary" {
  count                        = 2
  identifier                   = "${local.name}-primary-${count.index}"
  cluster_identifier           = aws_rds_cluster.primary.id
  instance_class               = var.db_instance_class
  engine                       = aws_rds_cluster.primary.engine
  engine_version               = aws_rds_cluster.primary.engine_version
  performance_insights_enabled = true
  auto_minor_version_upgrade   = true
}
resource "aws_rds_cluster" "dr" {
  provider                  = aws.dr
  cluster_identifier        = "${local.name}-dr"
  global_cluster_identifier = aws_rds_global_cluster.main.id
  engine                    = aws_rds_global_cluster.main.engine
  engine_version            = aws_rds_global_cluster.main.engine_version
  db_subnet_group_name      = module.dr.db_subnet_group
  vpc_security_group_ids    = [module.dr.db_sg]
  kms_key_id                = aws_kms_replica_key.dr.arn
  storage_encrypted         = true
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-dr-final"
  depends_on                = [aws_rds_cluster_instance.primary]
  lifecycle { ignore_changes = [replication_source_identifier, global_cluster_identifier] }
}
resource "aws_rds_cluster_instance" "dr" {
  provider           = aws.dr
  identifier         = "${local.name}-dr-0"
  cluster_identifier = aws_rds_cluster.dr.id
  instance_class     = var.db_instance_class
  engine             = aws_rds_cluster.dr.engine
  engine_version     = aws_rds_cluster.dr.engine_version
}

# ---------------- גיבויים חוצי אזור (AWS Backup) ----------------
resource "aws_backup_vault" "primary" {
  name        = "${local.name}-vault"
  kms_key_arn = aws_kms_key.primary.arn
}
resource "aws_backup_vault" "dr" {
  provider    = aws.dr
  name        = "${local.name}-vault-dr"
  kms_key_arn = aws_kms_replica_key.dr.arn
}
resource "aws_backup_plan" "main" {
  name = "${local.name}-plan"
  rule {
    rule_name         = "daily"
    target_vault_name = aws_backup_vault.primary.name
    schedule          = "cron(0 2 * * ? *)"
    lifecycle { delete_after = 90 }
    copy_action {
      destination_vault_arn = aws_backup_vault.dr.arn
      lifecycle { delete_after = 90 }
    }
  }
  rule {
    rule_name         = "monthly"
    target_vault_name = aws_backup_vault.primary.name
    schedule          = "cron(0 3 1 * ? *)"
    lifecycle { delete_after = 2555 } # 7 שנים — לפי דרישות שמירת רשומות של הרגולטור
    copy_action {
      destination_vault_arn = aws_backup_vault.dr.arn
      lifecycle { delete_after = 2555 }
    }
  }
}
resource "aws_iam_role" "backup" {
  name = "${local.name}-backup"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "backup.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "backup" {
  role       = aws_iam_role.backup.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup"
}
resource "aws_backup_selection" "db" {
  name         = "${local.name}-db"
  plan_id      = aws_backup_plan.main.id
  iam_role_arn = aws_iam_role.backup.arn
  resources    = [aws_rds_cluster.primary.arn]
}

# ---------------- מקור עם מעבר אוטומטי (Route 53 failover) ----------------
resource "aws_route53_health_check" "primary" {
  fqdn              = module.primary.alb_dns
  port              = 443
  type              = "HTTPS"
  resource_path     = "/healthz"
  failure_threshold = 3
  request_interval  = 10
}
resource "aws_route53_record" "origin_primary" {
  zone_id         = local.zone_id
  name            = local.origin_host
  type            = "A"
  set_identifier  = "primary"
  health_check_id = aws_route53_health_check.primary.id
  failover_routing_policy { type = "PRIMARY" }
  alias {
    name                   = module.primary.alb_dns
    zone_id                = module.primary.alb_zone_id
    evaluate_target_health = true
  }
}
resource "aws_route53_record" "origin_dr" {
  zone_id        = local.zone_id
  name           = local.origin_host
  type           = "A"
  set_identifier = "dr"
  failover_routing_policy { type = "SECONDARY" }
  alias {
    name                   = module.dr.alb_dns
    zone_id                = module.dr.alb_zone_id
    evaluate_target_health = true
  }
}

# ---------------- WAF והגנה מעומסים ומתקפות ----------------
resource "aws_wafv2_web_acl" "main" {
  provider = aws.global
  name     = local.name
  scope    = "CLOUDFRONT"
  default_action {
    allow {}
  }
  rule {
    name     = "rate-limit"
    priority = 1
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = var.waf_rate_limit
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "rate"
      sampled_requests_enabled   = true
    }
  }
  dynamic "rule" {
    for_each = { common = "AWSManagedRulesCommonRuleSet", badinputs = "AWSManagedRulesKnownBadInputsRuleSet", iprep = "AWSManagedRulesAmazonIpReputationList", anon = "AWSManagedRulesAnonymousIpList" }
    content {
      name     = rule.key
      priority = 10 + index(["common", "badinputs", "iprep", "anon"], rule.key)
      override_action {
        none {}
      }
      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = rule.value
        }
      }
      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = rule.key
        sampled_requests_enabled   = true
      }
    }
  }
  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = local.name
    sampled_requests_enabled   = true
  }
}

# ---------------- CloudFront: הפצה עולמית (גם WebSocket) ----------------
data "aws_cloudfront_cache_policy" "disabled" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "optimized" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all_viewer" { name = "Managed-AllViewer" }
resource "aws_cloudfront_distribution" "main" {
  provider        = aws.global
  enabled         = true
  aliases         = local.hosts
  web_acl_id      = aws_wafv2_web_acl.main.arn
  price_class     = "PriceClass_All"
  http_version    = "http2and3"
  is_ipv6_enabled = true
  origin {
    domain_name = local.origin_host
    origin_id   = "app"
    custom_origin_config {
      http_port                = 80
      https_port               = 443
      origin_protocol_policy   = "https-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 60
      origin_keepalive_timeout = 60
    }
  }
  # ברירת מחדל: ללא מטמון, כל הכותרות (כולל Host — להפרדת אתר/פאנל) מועברות; WebSocket נתמך
  default_cache_behavior {
    target_origin_id         = "app"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    compress                 = true
  }
  ordered_cache_behavior {
    path_pattern             = "/flags/*"
    target_origin_id         = "app"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = data.aws_cloudfront_cache_policy.optimized.id
    origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer.id
    compress                 = true
  }
  restrictions {
    geo_restriction {
      # אזורי השירות המורשים בלבד (בנוסף לבדיקת המיקום באפליקציה)
      restriction_type = length(var.allowed_countries) > 0 ? "whitelist" : "none"
      locations        = var.allowed_countries
    }
  }
  viewer_certificate {
    acm_certificate_arn      = module.cert_cf.arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}
resource "aws_shield_protection" "cf" {
  count        = var.enable_shield_advanced ? 1 : 0
  provider     = aws.global
  name         = "${local.name}-cf"
  resource_arn = aws_cloudfront_distribution.main.arn
}

resource "aws_route53_record" "public" {
  for_each = toset(local.hosts)
  zone_id  = local.zone_id
  name     = each.value
  type     = "A"
  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}
