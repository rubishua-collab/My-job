-- אורבט — סכמת מסד הנתונים (PostgreSQL 14+)
-- כל סכום כספי נשמר באגורות (bigint) כדי למנוע שגיאות עיגול.

CREATE TABLE IF NOT EXISTS schema_version (v int PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());

-- ---------- משתמשים והיררכיה ----------
CREATE TABLE IF NOT EXISTS users (
  id            bigserial PRIMARY KEY,
  role          text NOT NULL CHECK (role IN ('owner','admin','agent','player')),
  parent_id     bigint REFERENCES users(id),
  username      text NOT NULL UNIQUE,
  display_name  text NOT NULL DEFAULT '',
  pass_hash     text NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  perms         jsonb NOT NULL DEFAULT '{}'::jsonb,
  limits        jsonb NOT NULL DEFAULT '{}'::jsonb,
  totp_secret   text,
  totp_enabled  boolean NOT NULL DEFAULT false,
  balance       bigint NOT NULL DEFAULT 0,
  is_test       boolean NOT NULL DEFAULT true,
  created_by    bigint REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_parent ON users(parent_id);

-- פרטי זיהוי — טבלה נפרדת, הגישה אליה לפי הרשאה בלבד
CREATE TABLE IF NOT EXISTS player_profiles (
  user_id       bigint PRIMARY KEY REFERENCES users(id),
  full_name     text,
  id_number     text,
  birth_date    date,
  phone         text,
  email         text,
  country       text,
  kyc_status    text NOT NULL DEFAULT 'pending' CHECK (kyc_status IN ('pending','verified','rejected','demo')),
  age_verified  boolean NOT NULL DEFAULT false,
  geo_status    text NOT NULL DEFAULT 'unknown',
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    text PRIMARY KEY,
  user_id       bigint NOT NULL REFERENCES users(id),
  surface       text NOT NULL CHECK (surface IN ('player','admin')),
  mfa_ok        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen     timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  user_agent    text,
  ip            text
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    bigint,
  actor_name  text,
  actor_role  text,
  action      text NOT NULL,
  target_id   bigint,
  target_name text,
  before      jsonb,
  after       jsonb,
  ip          text
);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at DESC);
CREATE INDEX IF NOT EXISTS audit_target ON audit_log(target_id);

-- ---------- ענפים, ליגות וכיסוי ----------
CREATE TABLE IF NOT EXISTS sports (
  id        serial PRIMARY KEY,
  key       text NOT NULL UNIQUE,
  name_he   text NOT NULL,
  name_en   text NOT NULL,
  icon      text NOT NULL DEFAULT 'ball',
  enabled   boolean NOT NULL DEFAULT false,
  in_package boolean NOT NULL DEFAULT true,
  sort      int NOT NULL DEFAULT 100,
  sr_sport_id text
);

CREATE TABLE IF NOT EXISTS leagues (
  id          serial PRIMARY KEY,
  sport_id    int NOT NULL REFERENCES sports(id),
  country_code text NOT NULL DEFAULT 'xx',
  country_he  text NOT NULL DEFAULT '',
  country_en  text NOT NULL DEFAULT '',
  name_he     text NOT NULL,
  name_en     text NOT NULL,
  enabled     boolean NOT NULL DEFAULT true,
  in_package  boolean NOT NULL DEFAULT true,
  featured    boolean NOT NULL DEFAULT false,
  sort        int NOT NULL DEFAULT 100,
  sr_tournament_id text UNIQUE,
  -- ארבע עמודות כיסוי נפרדות
  cov_live_score   boolean NOT NULL DEFAULT false,
  cov_events       boolean NOT NULL DEFAULT false,
  cov_prematch_odds boolean NOT NULL DEFAULT false,
  cov_live_odds    boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS leagues_sport ON leagues(sport_id);

-- ---------- משחקים ----------
CREATE TABLE IF NOT EXISTS matches (
  id            bigserial PRIMARY KEY,
  league_id     int NOT NULL REFERENCES leagues(id),
  home_he text NOT NULL, home_en text NOT NULL,
  away_he text NOT NULL, away_en text NOT NULL,
  start_at      timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'scheduled'
                CHECK (status IN ('scheduled','live','ended','postponed','abandoned','cancelled','interrupted')),
  ld_id         text UNIQUE,        -- מזהה בחיבור נתוני המשחק (Live Data)
  uof_id        text UNIQUE,        -- מזהה בחיבור היחסים (Unified Odds Feed)
  mapping_status text NOT NULL DEFAULT 'unmatched' CHECK (mapping_status IN ('matched','review','unmatched','rejected')),
  mapping_score numeric(4,3),
  mapping_note  text,
  score         jsonb NOT NULL DEFAULT '{"home":0,"away":0}'::jsonb,
  clock         jsonb NOT NULL DEFAULT '{}'::jsonb,
  ld_seq        bigint NOT NULL DEFAULT 0,
  ld_updated_at timestamptz,
  odds_updated_at timestamptz,
  odds_score    jsonb,              -- התוצאה שהיחסים האחרונים חושבו לפיה
  sync_state    text NOT NULL DEFAULT 'ok' CHECK (sync_state IN ('ok','score_pending','recovering','feed_down')),
  version       bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS matches_start ON matches(start_at);
CREATE INDEX IF NOT EXISTS matches_status ON matches(status);

CREATE TABLE IF NOT EXISTS match_events (
  id            bigserial PRIMARY KEY,
  match_id      bigint NOT NULL REFERENCES matches(id),
  provider_event_id text NOT NULL,
  seq           bigint,
  type          text NOT NULL,      -- goal, goal_cancelled, card, period, score_correction, point ...
  team          text,               -- home / away
  minute        int,
  text_he       text,
  data          jsonb NOT NULL DEFAULT '{}'::jsonb,
  cancelled     boolean NOT NULL DEFAULT false,
  provider_ts   timestamptz,
  received_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, provider_event_id)
);

-- ---------- שווקים ויחסים ----------
CREATE TABLE IF NOT EXISTS markets (
  id          bigserial PRIMARY KEY,
  match_id    bigint NOT NULL REFERENCES matches(id),
  key         text NOT NULL,          -- למשל 1x2, ou:2.5, hcp:-0.5, ht_1x2
  name_he     text NOT NULL,
  grp         text NOT NULL DEFAULT 'main',
  is_live     boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'active'
              CHECK (status IN ('active','suspended','deactivated','settled','cancelled')),
  -- סיבות השהיה נפרדות; השוק פעיל רק כשאין אף סיבה
  hold_bet_stop  boolean NOT NULL DEFAULT false,
  hold_score     boolean NOT NULL DEFAULT false,
  hold_feed      boolean NOT NULL DEFAULT false,
  hold_provider  boolean NOT NULL DEFAULT false,
  hold_manual    boolean NOT NULL DEFAULT false,
  version     bigint NOT NULL DEFAULT 1,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, key)
);

CREATE TABLE IF NOT EXISTS outcomes (
  id          bigserial PRIMARY KEY,
  market_id   bigint NOT NULL REFERENCES markets(id),
  key         text NOT NULL,
  name_he     text NOT NULL,
  odds        numeric(8,3) NOT NULL,
  prev_odds   numeric(8,3),
  odds_version bigint NOT NULL DEFAULT 1,
  active      boolean NOT NULL DEFAULT true,
  result      text CHECK (result IN ('won','lost','void','half_won','half_lost')),
  UNIQUE (market_id, key)
);

-- היסטוריית הכרעות (נשמרת גם אחרי תיקון)
CREATE TABLE IF NOT EXISTS settlements (
  id          bigserial PRIMARY KEY,
  market_id   bigint NOT NULL REFERENCES markets(id),
  kind        text NOT NULL CHECK (kind IN ('settle','rollback','cancel','rollback_cancel')),
  results     jsonb,
  provider_msg_id text,
  void_reason text,
  at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (market_id, kind, provider_msg_id)
);

-- ---------- טפסים ותנועות ----------
CREATE TABLE IF NOT EXISTS tickets (
  id          bigserial PRIMARY KEY,
  ref         text NOT NULL UNIQUE,
  user_id     bigint NOT NULL REFERENCES users(id),
  idem_key    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('single','combo')),
  stake       bigint NOT NULL CHECK (stake > 0),
  total_odds  numeric(12,3) NOT NULL,
  potential_return bigint NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost','void','cancelled')),
  payout      bigint NOT NULL DEFAULT 0,
  is_live     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  settled_at  timestamptz,
  UNIQUE (user_id, idem_key)
);
CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_status ON tickets(status);

CREATE TABLE IF NOT EXISTS ticket_selections (
  id          bigserial PRIMARY KEY,
  ticket_id   bigint NOT NULL REFERENCES tickets(id),
  outcome_id  bigint NOT NULL REFERENCES outcomes(id),
  market_id   bigint NOT NULL REFERENCES markets(id),
  match_id    bigint NOT NULL REFERENCES matches(id),
  odds        numeric(8,3) NOT NULL,
  odds_version bigint NOT NULL,
  label_he    text NOT NULL,
  result      text CHECK (result IN ('won','lost','void','half_won','half_lost'))
);
CREATE INDEX IF NOT EXISTS sel_ticket ON ticket_selections(ticket_id);
CREATE INDEX IF NOT EXISTS sel_market ON ticket_selections(market_id);

CREATE TABLE IF NOT EXISTS transactions (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id),
  at          timestamptz NOT NULL DEFAULT now(),
  type        text NOT NULL CHECK (type IN ('stake','payout','refund','correction','deposit','withdrawal','adjustment')),
  amount      bigint NOT NULL,        -- חיובי = זיכוי, שלילי = חיוב
  balance_after bigint NOT NULL,
  ticket_id   bigint REFERENCES tickets(id),
  settlement_id bigint REFERENCES settlements(id),
  actor_id    bigint REFERENCES users(id),
  note        text
);
CREATE INDEX IF NOT EXISTS tx_user ON transactions(user_id, at DESC);
CREATE INDEX IF NOT EXISTS tx_ticket ON transactions(ticket_id);
-- תשלום זכייה אחד לכל הכרעה של טופס
CREATE UNIQUE INDEX IF NOT EXISTS tx_once ON transactions(ticket_id, settlement_id, type) WHERE settlement_id IS NOT NULL;

-- ---------- משחק אחראי ----------
CREATE TABLE IF NOT EXISTS rg_limits (
  user_id     bigint NOT NULL REFERENCES users(id),
  kind        text NOT NULL CHECK (kind IN ('deposit','loss','time')),
  period      text NOT NULL CHECK (period IN ('day','week','month')),
  amount      bigint,                 -- אגורות או דקות
  pending_amount bigint,
  pending_from timestamptz,
  pending_remove boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, period)
);

CREATE TABLE IF NOT EXISTS restrictions (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id),
  kind        text NOT NULL CHECK (kind IN ('timeout','self_exclusion','operator_block')),
  reason_he   text NOT NULL,
  starts_at   timestamptz NOT NULL DEFAULT now(),
  ends_at     timestamptz,            -- null = ללא הגבלת זמן
  created_by  bigint REFERENCES users(id),
  lifted_at   timestamptz,
  lifted_by   bigint REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS restr_user ON restrictions(user_id);

CREATE TABLE IF NOT EXISTS play_sessions (
  user_id     bigint NOT NULL REFERENCES users(id),
  day         date NOT NULL,
  minutes     int NOT NULL DEFAULT 0,
  last_tick   timestamptz,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id     bigint NOT NULL REFERENCES users(id),
  kind        text NOT NULL CHECK (kind IN ('match','league')),
  ref_id      bigint NOT NULL,
  PRIMARY KEY (user_id, kind, ref_id)
);

-- ---------- חיבורים, ציות ותפעול ----------
CREATE TABLE IF NOT EXISTS feed_status (
  feed        text PRIMARY KEY CHECK (feed IN ('live_data','odds')),
  provider    text NOT NULL DEFAULT 'demo',
  state       text NOT NULL DEFAULT 'down' CHECK (state IN ('up','delayed','down','recovering')),
  last_msg_at timestamptz,
  last_alive_at timestamptz,
  since       timestamptz NOT NULL DEFAULT now(),
  note        text,
  affected    jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS feed_incidents (
  id          bigserial PRIMARY KEY,
  feed        text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  kind        text NOT NULL,
  affected    jsonb NOT NULL DEFAULT '[]'::jsonb,
  recovered_msgs int NOT NULL DEFAULT 0,
  duplicates  int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS feed_raw (
  id          bigserial PRIMARY KEY,
  feed        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  msg         jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS compliance_items (
  key         text PRIMARY KEY,
  label_he    text NOT NULL,
  value       text,
  status      text NOT NULL DEFAULT 'missing' CHECK (status IN ('missing','configured','verified')),
  verified_by bigint REFERENCES users(id),
  verified_at timestamptz,
  evidence    text,
  sort        int NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS commands (
  id          bigserial PRIMARY KEY,
  target      text NOT NULL,          -- ingest
  cmd         text NOT NULL,
  args        jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id    bigint,
  created_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz,
  result      jsonb
);

CREATE TABLE IF NOT EXISTS latency_samples (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,          -- server_to_screen / provider_to_server
  ms          numeric(10,1) NOT NULL,
  device      text,
  topic       text
);

CREATE TABLE IF NOT EXISTS bus_payloads (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  payload     jsonb NOT NULL
);

-- התאמה בין שני החיבורים: מועמד להתאמה שממתין לבדיקה
ALTER TABLE matches ADD COLUMN IF NOT EXISTS mapping_candidate bigint;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS sport_key text;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS sort int NOT NULL DEFAULT 100;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS specifier text;

-- מצב השוק מחושב תמיד מתוך סיבות ההשהיה העדכניות (NEW), בכל עדכון — אי אפשר ״לשכוח״ לחשב אותו
CREATE OR REPLACE FUNCTION markets_status() RETURNS trigger AS $$
BEGIN
  IF NEW.status NOT IN ('settled','cancelled','deactivated') THEN
    NEW.status := CASE WHEN NEW.hold_bet_stop OR NEW.hold_score OR NEW.hold_feed OR NEW.hold_provider OR NEW.hold_manual
                       THEN 'suspended' ELSE 'active' END;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS markets_status_trg ON markets;
CREATE TRIGGER markets_status_trg BEFORE INSERT OR UPDATE ON markets FOR EACH ROW EXECUTE FUNCTION markets_status();

-- =====================================================================
-- שדרוג: בדיקת זמנים (כלל 25 השניות), פניות וערעורים, ראיות ותיעוד
-- =====================================================================

-- גרסאות תקנון — כל טופס שומר את הגרסה שחלה עליו
CREATE TABLE IF NOT EXISTS terms_versions (
  version     text PRIMARY KEY,
  effective_from timestamptz NOT NULL DEFAULT now(),
  window_ms   int NOT NULL DEFAULT 25000,          -- חלון כלל הזמן
  summary_he  text NOT NULL,
  body_he     text NOT NULL,
  combo_rule  text NOT NULL DEFAULT 'void_leg_odds_1' -- בטופס משולב: בחירה שנפסלה נחשבת ביחס 1
);

-- בקשת הימור: הרגע הראשון שבו הבקשה הגיעה לשרת. ניסיון חוזר לא משנה אותו.
CREATE TABLE IF NOT EXISTS ticket_requests (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id),
  idem_key    text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts    int NOT NULL DEFAULT 1,
  last_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status      text NOT NULL DEFAULT 'received' CHECK (status IN ('received','accepted','rejected')),
  reject_code text,
  reject_reason text,
  payload     jsonb,
  ticket_id   bigint REFERENCES tickets(id),
  region      text,
  UNIQUE (user_id, idem_key)
);

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS received_at timestamptz;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS terms_version text;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS request_id bigint;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS region text;

ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS odds_seen numeric(8,3);       -- היחס שהשחקן בחר במסך
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS seen_version bigint;
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS market_version bigint;        -- גרסת השוק ברגע האישור
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS odds_published_at timestamptz;-- מתי היחס שאושר נקלט באתר
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS market_key text;
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS outcome_key text;
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS void_override boolean NOT NULL DEFAULT false; -- נפסלה בהחלטת בדיקה
ALTER TABLE ticket_selections ADD COLUMN IF NOT EXISTS void_review_id bigint;

-- היסטוריית יחסים — לבדיקה אם הוצע יחס ישן
CREATE TABLE IF NOT EXISTS odds_log (
  id          bigserial PRIMARY KEY,
  outcome_id  bigint NOT NULL REFERENCES outcomes(id),
  market_id   bigint NOT NULL,
  odds        numeric(8,3) NOT NULL,
  version     bigint NOT NULL,
  active      boolean NOT NULL,
  score_ctx   jsonb,             -- התוצאה שהספק חישב לפיה
  at          timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS odds_log_o ON odds_log(outcome_id, at);
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS published_at timestamptz;

-- היסטוריית מצב שוק — מתי הושהה, מתי נפתח ובאיזו סיבה
CREATE TABLE IF NOT EXISTS market_log (
  id          bigserial PRIMARY KEY,
  market_id   bigint NOT NULL REFERENCES markets(id),
  match_id    bigint NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  status      text NOT NULL,
  holds       text[] NOT NULL DEFAULT '{}',
  version     bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS market_log_m ON market_log(market_id, at);
CREATE INDEX IF NOT EXISTS market_log_match ON market_log(match_id, at);

CREATE OR REPLACE FUNCTION markets_log_fn() RETURNS trigger AS $$
DECLARE h text[] := '{}';
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status OR NEW.hold_bet_stop IS DISTINCT FROM OLD.hold_bet_stop
     OR NEW.hold_score IS DISTINCT FROM OLD.hold_score OR NEW.hold_feed IS DISTINCT FROM OLD.hold_feed
     OR NEW.hold_provider IS DISTINCT FROM OLD.hold_provider OR NEW.hold_manual IS DISTINCT FROM OLD.hold_manual THEN
    IF NEW.hold_bet_stop THEN h := array_append(h, 'bet_stop'); END IF;
    IF NEW.hold_score THEN h := array_append(h, 'score'); END IF;
    IF NEW.hold_feed THEN h := array_append(h, 'feed'); END IF;
    IF NEW.hold_provider THEN h := array_append(h, 'provider'); END IF;
    IF NEW.hold_manual THEN h := array_append(h, 'manual'); END IF;
    INSERT INTO market_log(market_id, match_id, status, holds, version) VALUES (NEW.id, NEW.match_id, NEW.status, h, NEW.version);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS markets_log_trg ON markets;
CREATE TRIGGER markets_log_trg AFTER INSERT OR UPDATE ON markets FOR EACH ROW EXECUTE FUNCTION markets_log_fn();

CREATE OR REPLACE FUNCTION odds_log_fn() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.odds_version IS DISTINCT FROM OLD.odds_version THEN
    INSERT INTO odds_log(outcome_id, market_id, odds, version, active, score_ctx)
    VALUES (NEW.id, NEW.market_id, NEW.odds, NEW.odds_version, NEW.active, NULLIF(current_setting('orbet.score_ctx', true), '')::jsonb); -- הגדרה שהתאפסה בחיבור משותף היא מחרוזת ריקה
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS odds_log_trg ON outcomes;
CREATE TRIGGER odds_log_trg AFTER INSERT OR UPDATE ON outcomes FOR EACH ROW EXECUTE FUNCTION odds_log_fn();

-- אירועי משחק: זמן התרחשות מאומת, רמת דיוק, ושרשרת זמנים אצל הספק
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS occurred_at timestamptz;        -- זמן ההתרחשות במגרש לפי המקור המוסמך
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS precision text;                 -- ms | s | min
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS uncertainty_ms int;             -- ± טווח אי־ודאות
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS source text;                    -- הספק שמסר את הזמן
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS time_field text;                -- איזה שדה אצל הספק מתאר את הזמן
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS provider_entered_at timestamptz;-- הוזן אצל הספק
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS provider_sent_at timestamptz;   -- נשלח מהספק
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS ordinal int;                    -- השער הראשון / השני של הקבוצה
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS var_state text;                 -- null | checking | confirmed | overturned
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS ref_event_id text;
ALTER TABLE match_events ADD COLUMN IF NOT EXISTS conflict jsonb;                 -- סתירה בין ספקים

-- כל גרסה של אירוע נשמרת (תיקון זמן, ביטול, אישור VAR)
CREATE TABLE IF NOT EXISTS event_versions (
  id          bigserial PRIMARY KEY,
  event_id    bigint NOT NULL REFERENCES match_events(id),
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind        text NOT NULL,   -- original | var_check | var_confirmed | var_overturned | time_correction | conflict | cancelled
  occurred_at timestamptz,
  precision   text,
  source      text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS event_versions_e ON event_versions(event_id);

-- מקורות מוסמכים לכל תחרות
CREATE TABLE IF NOT EXISTS competition_sources (
  league_id   int PRIMARY KEY REFERENCES leagues(id),
  odds_provider text NOT NULL DEFAULT 'sportradar_uof',
  event_provider text NOT NULL DEFAULT 'sportradar_ld',
  time_field  text NOT NULL DEFAULT 'event.time',
  expected_precision text NOT NULL DEFAULT 's',
  official_data boolean NOT NULL DEFAULT false,
  rights_verified boolean NOT NULL DEFAULT false,
  candidates  text[] NOT NULL DEFAULT '{}',
  notes       text,
  updated_by  bigint REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- מדדי ספקים לפי ליגה (להשוואה ולמסך בריאות הלייב)
CREATE TABLE IF NOT EXISTS provider_samples (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  provider    text NOT NULL,
  league_id   int,
  match_id    bigint,
  kind        text NOT NULL,   -- event_latency | bet_stop_latency | correction | gap | recovery | conflict
  ms          numeric(12,1),
  verified    boolean
);
CREATE INDEX IF NOT EXISTS provider_samples_k ON provider_samples(provider, league_id, kind, at);

-- פניות בדיקת זמנים וערעורים
CREATE TABLE IF NOT EXISTS reviews (
  id          bigserial PRIMARY KEY,
  ref         text NOT NULL UNIQUE,
  ticket_id   bigint NOT NULL REFERENCES tickets(id),
  selection_id bigint NOT NULL REFERENCES ticket_selections(id),
  event_id    bigint REFERENCES match_events(id),
  player_id   bigint NOT NULL REFERENCES users(id),
  opened_by   bigint NOT NULL REFERENCES users(id),     -- מי הגיש
  source      text NOT NULL CHECK (source IN ('player','agent','admin')),
  note        text,
  status      text NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_review','awaiting_data','escalated','decided','appealed','closed')),
  assigned_to bigint REFERENCES users(id),
  recommendation text CHECK (recommendation IN ('keep','void')),
  recommendation_reason text,
  recommended_by bigint REFERENCES users(id),
  decision    text CHECK (decision IN ('keep','void','no_data')),
  decision_reason text,
  decided_by  bigint REFERENCES users(id),
  decided_at  timestamptz,
  decision_level text,                                   -- admin | owner
  analysis    jsonb,                                     -- תמונת הראיות ברגע ההחלטה
  money_delta bigint NOT NULL DEFAULT 0,
  parent_id   bigint REFERENCES reviews(id),             -- ערעור מצביע על הפנייה המקורית
  reopened    int NOT NULL DEFAULT 0,
  reopen_reason text,
  version     int NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- לחיצה חוזרת על אותה בחירה ואותו אירוע פותחת את הפנייה הקיימת
CREATE UNIQUE INDEX IF NOT EXISTS reviews_once ON reviews(selection_id, coalesce(event_id, 0)) WHERE parent_id IS NULL;
CREATE INDEX IF NOT EXISTS reviews_status ON reviews(status, created_at);

CREATE TABLE IF NOT EXISTS review_log (
  id          bigserial PRIMARY KEY,
  review_id   bigint NOT NULL REFERENCES reviews(id),
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    bigint REFERENCES users(id),
  actor_name  text,
  actor_role  text,
  action      text NOT NULL,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  visible_to_player boolean NOT NULL DEFAULT false,
  message_he  text
);
CREATE INDEX IF NOT EXISTS review_log_r ON review_log(review_id);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS review_id bigint REFERENCES reviews(id);
-- החלטה אחת = תנועה כספית אחת לכל היותר לכל טופס
CREATE UNIQUE INDEX IF NOT EXISTS tx_review_once ON transactions(ticket_id, review_id) WHERE review_id IS NOT NULL;

-- הודעות בתוך האתר והתראות לניהול
CREATE TABLE IF NOT EXISTS notifications (
  id          bigserial PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users(id),
  at          timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,
  title_he    text NOT NULL,
  body_he     text NOT NULL,
  link        text,
  review_id   bigint REFERENCES reviews(id),
  read_at     timestamptz
);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, at DESC);

-- סמכות כתיבה: רק אזור אחד מאשר טפסים ומעדכן יתרות בכל רגע
CREATE TABLE IF NOT EXISTS region_authority (
  id          int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  active_region text NOT NULL,
  epoch       bigint NOT NULL DEFAULT 1,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  changed_by  text,
  note        text
);
CREATE TABLE IF NOT EXISTS drills (
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL,       -- region_failover | feed_disconnect
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  recovery_ms int,
  result      jsonb
);
CREATE TABLE IF NOT EXISTS clock_samples (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  host        text NOT NULL,
  skew_ms     numeric(10,2) NOT NULL
);
-- חישוב מחודש אחרי פסילת בחירה — היחס והסכום המקוריים שאושרו נשמרים בעמודות הקיימות
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS eff_total_odds numeric(12,3);
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS eff_potential_return bigint;

-- ---------- ספק נתונים TifoSports ----------
-- המזהים של הספק נשמרים לצד המזהים שלנו: אירוע, שוק ואפשרות הימור נשארים אותו מזהה מלפני המשחק ועד ההכרעה
ALTER TABLE sports  ADD COLUMN IF NOT EXISTS tf_sport_id int UNIQUE;
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS tf_league_id bigint UNIQUE;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS tf_event_id bigint UNIQUE;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS live_coverage boolean;           -- false = נסגר בלי כיסוי לייב (not_live)
ALTER TABLE matches ADD COLUMN IF NOT EXISTS close_reason text;               -- finished | interrupted | abandoned | not_live | withdrawn
ALTER TABLE matches ADD COLUMN IF NOT EXISTS tf_updated_at timestamptz;       -- updated_at של הספק — הנתון החדש גובר
ALTER TABLE markets ADD COLUMN IF NOT EXISTS tf_market_id bigint UNIQUE;      -- שוק במשחק (ספרה ראשונה 7)
ALTER TABLE markets ADD COLUMN IF NOT EXISTS tf_dict_id bigint;               -- שוק במילון (ספרה ראשונה 3)
ALTER TABLE markets ADD COLUMN IF NOT EXISTS line numeric(8,2);
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS tf_outcome_id bigint UNIQUE;    -- אפשרות הימור (ספרה ראשונה 4)
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS tf_status text;                 -- open | suspended | closed | settled
ALTER TABLE outcomes ADD COLUMN IF NOT EXISTS tf_updated_at timestamptz;
-- כל שורת הכרעה מהספק נשמרת פעם אחת לפי המזהה שלה — עדכון כפול לא מזכה פעמיים, ותיקון נשמר בהיסטוריה
CREATE TABLE IF NOT EXISTS tf_settlements (
  id          bigint PRIMARY KEY,          -- מזהה ההכרעה אצל הספק
  event_id    bigint NOT NULL,
  outcome_id  bigint NOT NULL,
  result      text NOT NULL,               -- won | lost | void | pending (חזרה מהכרעה)
  correction  boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now(),
  via         text NOT NULL DEFAULT 'socket',
  previous    text,                        -- התוצאה שהייתה לפני השורה הזו
  applied     boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS tf_settlements_outcome ON tf_settlements(outcome_id, received_at);
-- בדיקות מול הספק ברגע שליחת טופס (/v1/outcomes) — לתיעוד ולמסך האדמין
CREATE TABLE IF NOT EXISTS provider_checks (
  id          bigserial PRIMARY KEY,
  request_id  bigint,
  stage       text NOT NULL,               -- submit | after_delay
  at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  ms          int,
  ok          boolean NOT NULL,
  code        text,
  detail      jsonb
);
ALTER TABLE matches ADD COLUMN IF NOT EXISTS stats jsonb;                     -- סטטיסטיקה מהספק (מערכות, קרנות, כרטיסים)

-- ---------- כניסה לחשבון משתמש מתוך הניהול (גישה זמנית) ----------
-- בפאנל: ההפעלה של המנהל נשארת שלו (user_id = המנהל המקורי); החשבון הפעיל נשמר בנפרד (act_user_id).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS act_user_id bigint REFERENCES users(id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS act_imp_id bigint;
-- באתר השחקנים: הפעלה זמנית שנפתחה על ידי מנהל — קשורה להפעלה המאומתת שלו ונגמרת איתה
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS impersonator_id bigint REFERENCES users(id);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS parent_session text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS imp_id bigint;
CREATE INDEX IF NOT EXISTS sessions_parent ON sessions(parent_session) WHERE parent_session IS NOT NULL;
CREATE TABLE IF NOT EXISTS impersonations (
  id           bigserial PRIMARY KEY,
  real_user_id bigint NOT NULL REFERENCES users(id),   -- המנהל שנכנס
  target_id    bigint NOT NULL REFERENCES users(id),   -- החשבון שנכנסו אליו
  via_id       bigint REFERENCES users(id),            -- החשבון שממנו עבר (בכניסה מקוננת)
  surface      text NOT NULL,                          -- admin | player
  admin_session text NOT NULL,                         -- ההפעלה המאומתת של המנהל (גיבוב)
  started_at   timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  end_reason   text,
  actions      int NOT NULL DEFAULT 0,
  ip           text
);
CREATE INDEX IF NOT EXISTS impersonations_real ON impersonations(real_user_id, started_at DESC);
-- קוד מעבר חד־פעמי לאתר השחקנים (דומיין אחר): 60 שניות, שימוש אחד
CREATE TABLE IF NOT EXISTS impersonation_tokens (
  token_hash   text PRIMARY KEY,
  imp_id       bigint NOT NULL REFERENCES impersonations(id),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz
);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS acting_as_id bigint;   -- בשם איזה חשבון בוצעה הפעולה
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS acting_as_name text;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS imp_id bigint;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS placed_by bigint REFERENCES users(id); -- טופס שנשלח על ידי מנהל מתוך חשבון השחקן
