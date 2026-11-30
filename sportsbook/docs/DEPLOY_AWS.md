# פריסה ל-AWS

> **לפני כל רכישה** — עברו על [COSTS.md](COSTS.md). הקבצים ב-`infra/aws` לא נבדקו עדיין ב-`terraform validate`/`plan` (אין Terraform בסביבת הבנייה). הריצו `terraform plan` ובדקו אותו לפני `apply`.

## מה נפרס
- **ECS Fargate (ARM/Graviton)**:
  - `api` — שרת ה-API וה-WebSocket מאחורי ALB. לפחות 2 מופעים, הרחבה אוטומטית לפי CPU עד 10.
  - `ingest` — שירות הקליטה. מופע פעיל אחד וקבוע, שלא תלוי במשתמשים מחוברים. בעדכון גרסה הוא עוצר ואז מופעל מחדש, ונעילת מנהיג במסד מונעת שני מופעים פעילים.
- **RDS PostgreSQL 16**:
  - Multi-AZ, מוצפן.
  - גיבוי יומי עם שחזור לכל נקודת זמן ב-14 הימים האחרונים.
  - הגנה ממחיקה, וצילום סופי לפני מחיקה.
  - הסיסמה מנוהלת ב-Secrets Manager.
- **ALB עם HTTPS** (TLS 1.2/1.3, תעודת ACM):
  - הדומיין הראשי ו-`www` → אתר השחקנים.
  - `admin.<domain>` → פאנל הניהול.
  - HTTP מופנה ל-HTTPS.
  - חיבורי WebSocket ארוכים (idle 120 שניות).
- **NAT עם IP יוצא קבוע** — לרישום אצל Sportradar אם נדרש (פלט `nat_egress_ip`).
- **CloudWatch**:
  - לוגים.
  - לוח בקרה.
  - התראות בדוא״ל (SNS) על:
    - עיכוב או ניתוק של כל חיבור בנפרד (מדד `FeedLagSeconds` / `FeedState` שהקליטה מדווחת).
    - שירות קליטה שלא רץ.
    - CPU של ה-API, שגיאות 5xx, CPU ונפח פנוי של המסד.

## שלבים
1. **חשבון AWS** עם משתמש בעל הרשאות. התקינו AWS CLI, Terraform 1.6+ ו-Docker.
2. **תמונה**:
   ```bash
   cd sportsbook/infra/aws && cp example.tfvars prod.tfvars   # מלאו domain, alert_email, image_tag
   terraform init
   terraform apply -var-file=prod.tfvars -target=aws_ecr_repository.app
   aws ecr get-login-password | docker login --username AWS --password-stdin <ECR>
   docker buildx build --platform linux/arm64 -t <ECR>:v0.1.0 --push ../..
   ```
3. **סודות**: ב-Secrets Manager (`orbet-prod/app`) הזינו JSON עם `OWNER_PASSWORD`. אחרי קבלת מפתחות Sportradar הוסיפו `SR_UOF_TOKEN`, `SR_UOF_BOOKMAKER_ID`, `SR_LD_USER` ו-`SR_LD_PASS`. המפתחות לא נשמרים בקוד, ב-Terraform או בדפדפן.
4. **פריסה מלאה**: `terraform apply -var-file=prod.tfvars`.
5. **חיבור הדומיין שבחרתם**:
   - `create_dns_zone = true`: Terraform יוצר Hosted Zone. מעתיקים את ה-`name_servers` מהפלט לרשם הדומיין (למשל דרך הממשק של הרשם). התעודה מאומתת אוטומטית תוך דקות עד שעות, לפי זמן ההתפשטות של ה-DNS.
   - אם הדומיין כבר מנוהל ב-Route 53: `create_dns_zone = false`.
   - החלפת דומיין בהמשך: משנים `domain` ומריצים `apply`.
6. **כניסה ראשונה**: נכנסים ל-`https://admin.<domain>` עם `owner` והסיסמה מהסוד, וסורקים את קוד ה-QR לאימות הדו־שלבי.
7. **מעבר לספק המסחרי**: `live_data_provider = "sportradar"`, `odds_provider = "sportradar"`, `sr_ld_host = "..."`, ואז `apply`. אחרי זה מריצים את בדיקת הקצה־לקצה בסעיף ״בדיקה עם אירוע אמיתי״ למטה.

## גיבוי ושחזור
- **אוטומטי**: גיבוי יומי עם יומני טרנזקציות. אפשר לשחזר לכל שנייה ב-14 הימים האחרונים (`db_backup_days`).
- **לפני כל עדכון גרסה**:
  ```bash
  aws rds create-db-snapshot --db-instance-identifier orbet-prod --db-snapshot-identifier pre-v0-2-0
  ```
- **שחזור לנקודת זמן** — יוצר מופע חדש; המקורי לא נפגע:
  ```bash
  aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier orbet-prod \
    --target-db-instance-identifier orbet-prod-restore --restore-time 2026-12-01T18:30:00Z \
    --db-subnet-group-name orbet-prod --vpc-security-group-ids <sg-db> --multi-az
  ```
  לאחר מכן:
  1. מעדכנים את `PGHOST` ב-Task Definitions לכתובת המופע המשוחזר (או מחליפים שמות בין המופעים).
  2. מריצים `aws ecs update-service --force-new-deployment` לשני השירותים.
  3. בודקים בפאנל ש״לייב וחיבורים״ ירוק ושהדוחות תואמים לתנועות.
- **תרגול**: מומלץ שחזור ניסיוני פעם בחודש לסביבה נפרדת.

## ניטור ועומסים
- **לוח CloudWatch** `orbet-prod` מציג:
  - עיכוב לכל חיבור.
  - CPU של ה-API ושל שירות הקליטה.
  - בקשות ושגיאות.
  - עומס על המסד.
- **בפאנל** — ״לייב וחיבורים״ מציג:
  - מצב כל חיבור.
  - משחקים מושפעים.
  - זמן הפצה מהשרת עד המסך (חציון ו־95%) לפי מכשיר.
- **לפני משחק גדול**: מעלים זמנית את `api_min_tasks` (למשל ל־4) כדי לא לחכות להרחבה האוטומטית.

## בדיקה עם אירוע אמיתי (אחרי חיבור הפיד המסחרי)
1. בוחרים משחק לייב עם כיסוי מלא, ופותחים אותו באייפון ובמחשב.
2. בזמן שער אמיתי בודקים בפאנל (״לייב וחיבורים״):
   - **מהספק עד השרת**: `provider_to_server`, לפי `timestamp` של Sportradar מול זמן הקבלה.
   - **מהשרת עד המסך**: `server_to_screen`, לפי מכשיר.
3. רושמים את המספרים בטבלה ב-[ACCEPTANCE.md](ACCEPTANCE.md).
