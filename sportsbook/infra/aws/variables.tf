variable "region" {
  description = "אזור ראשי. ברירת מחדל: פרנקפורט. לבחור לפי מדינות הפעילות, מיקום הנתונים הנדרש והשהיה שנמדדה בפועל מול ספקי הלייב (ראו docs/DEPLOY_AWS.md)."
  type        = string
  default     = "eu-central-1"
}
variable "dr_region" {
  description = "אזור גיבוי בגאוגרפיה נפרדת. ברירת מחדל: אירלנד."
  type        = string
  default     = "eu-west-1"
}
variable "environment" {
  type    = string
  default = "prod"
}
variable "app_mode" {
  type    = string
  default = "demo"
}
variable "domain" { type = string }
variable "create_dns_zone" {
  type    = bool
  default = true
}
variable "ecr_repository_url" { type = string }
variable "ecr_repository_url_dr" {
  description = "מאגר תמונות משוכפל באזור הגיבוי (ECR replication)"
  type        = string
}
variable "image_tag" { type = string }
variable "alert_email" { type = string }
variable "aurora_version" {
  type    = string
  default = "16.4"
}
variable "db_instance_class" {
  type    = string
  default = "db.r7g.large"
}
variable "api_cpu" {
  type    = number
  default = 1024
}
variable "api_memory" {
  type    = number
  default = 2048
}
variable "api_min_tasks" {
  type    = number
  default = 3
}
variable "api_max_tasks" {
  type    = number
  default = 20
}
variable "ingest_cpu" {
  type    = number
  default = 1024
}
variable "ingest_memory" {
  type    = number
  default = 2048
}
variable "live_data_provider" {
  type    = string
  default = "demo"
}
variable "odds_provider" {
  type    = string
  default = "demo"
}
variable "sr_uof_host" {
  type    = string
  default = "mq.betradar.com"
}
variable "sr_uof_api_host" {
  type    = string
  default = "api.betradar.com"
}
variable "sr_ld_host" {
  type    = string
  default = ""
}
variable "feed_lag_alarm_seconds" {
  type    = number
  default = 10
}
variable "waf_rate_limit" {
  description = "מספר בקשות מרבי לכתובת IP ב-5 דקות"
  type        = number
  default     = 3000
}
variable "allowed_countries" {
  description = "קודי מדינות מורשות (ISO). ריק = ללא הגבלה ברמת CloudFront"
  type        = list(string)
  default     = []
}
variable "enable_shield_advanced" {
  description = "AWS Shield Advanced — הגנת DDoS מורחבת עם צוות תגובה 24/7. מנוי בהתחייבות לשנה (כ־$3,000 לחודש). כבוי כברירת מחדל; להפעיל לפני כסף אמיתי ועומס גבוה (ראו COSTS.md)"
  type        = bool
  default     = false
}
