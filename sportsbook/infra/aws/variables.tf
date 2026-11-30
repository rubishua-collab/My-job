variable "region" {
  description = "אזור AWS. ברירת מחדל: פרנקפורט (קרוב לישראל). אפשר il-central-1 (תל אביב) אם הרגולציה דורשת אחסון מקומי."
  type        = string
  default     = "eu-central-1"
}
variable "environment" {
  type    = string
  default = "prod"
}
variable "app_mode" {
  description = "demo = סביבת הדגמה עם יתרות בדיקה; real = כסף אמיתי (נחסם עד שכל פריטי הציות מאומתים)"
  type        = string
  default     = "demo"
}
variable "domain" {
  description = "הדומיין הראשי של אתר השחקנים. פאנל הניהול יעלה ב-admin.<domain>"
  type        = string
}
variable "create_dns_zone" {
  description = "true = ליצור Hosted Zone חדש (ואז לעדכן את שרתי ה-NS אצל רשם הדומיין)"
  type        = bool
  default     = true
}
variable "image_tag" {
  type = string
}
variable "alert_email" {
  type = string
}
variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}
variable "db_storage_gb" {
  type    = number
  default = 50
}
variable "db_multi_az" {
  type    = bool
  default = true
}
variable "db_backup_days" {
  type    = number
  default = 14
}
variable "api_cpu" {
  type    = number
  default = 512
}
variable "api_memory" {
  type    = number
  default = 1024
}
variable "api_min_tasks" {
  type    = number
  default = 2
}
variable "api_max_tasks" {
  type    = number
  default = 10
}
variable "ingest_cpu" {
  type    = number
  default = 512
}
variable "ingest_memory" {
  type    = number
  default = 1024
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
