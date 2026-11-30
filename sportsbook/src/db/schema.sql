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
