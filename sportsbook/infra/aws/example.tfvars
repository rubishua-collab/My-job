# העתיקו ל-prod.tfvars ומלאו. אין לשמור כאן סודות — הם נכנסים ל-Secrets Manager.
domain                = "example.com" # האתר: example.com · הפאנל: admin.example.com
create_dns_zone       = true
region                = "eu-central-1"
dr_region             = "eu-west-1"
ecr_repository_url    = "123456789012.dkr.ecr.eu-central-1.amazonaws.com/orbet"
ecr_repository_url_dr = "123456789012.dkr.ecr.eu-west-1.amazonaws.com/orbet"
image_tag             = "v0.2.0"
alert_email           = "ops@example.com"
app_mode              = "demo"
live_data_provider    = "demo" # sportradar אחרי חוזה ומפתחות
odds_provider         = "demo"
allowed_countries     = ["CY", "GR"] # אזורי השירות: קפריסין ויוון בלבד (ישראל והמזרח התיכון חסומים)
enable_shield_advanced = false # להפעיל לפני כסף אמיתי — התחייבות לשנה, כ־$3,000 לחודש
