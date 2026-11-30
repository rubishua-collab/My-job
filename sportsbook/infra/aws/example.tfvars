# העתיקו ל-prod.tfvars ומלאו. אין לשמור כאן סודות — הם נכנסים ל-Secrets Manager.
domain             = "example.com" # האתר: example.com · הפאנל: admin.example.com
create_dns_zone    = true
image_tag          = "v0.1.0"
alert_email        = "ops@example.com"
app_mode           = "demo"
live_data_provider = "demo" # sportradar אחרי קבלת מפתחות
odds_provider      = "demo" # sportradar אחרי קבלת מפתחות
db_instance_class  = "db.t4g.medium"
db_multi_az        = true
api_min_tasks      = 2
api_max_tasks      = 10
