-- 降雪イベント記録（Cloudflare D1）。適用: wrangler d1 migrations apply snowcast-events --remote
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
  interval_min INTEGER NOT NULL DEFAULT 10,      -- 記録間隔(分)。10/20/30/60
  started_at INTEGER NOT NULL,                   -- ms
  ended_at INTEGER,
  end_reason TEXT,                               -- manual | auto_max_duration
  first_obs_time INTEGER,                        -- 記録済み観測時刻の範囲(ms)
  last_obs_time INTEGER,
  last_run_at INTEGER,                           -- 最後に記録処理が動いた時刻（取得時刻。観測時刻とは別）
  last_status TEXT,                              -- ok | skip_same | skip_interval | error
  last_error TEXT,
  run_count INTEGER NOT NULL DEFAULT 0,
  fail_count INTEGER NOT NULL DEFAULT 0,
  record_count INTEGER NOT NULL DEFAULT 0
);
-- 同時に進行できるイベントは1件だけ（無料枠の書込み量を一定に保つ）
CREATE UNIQUE INDEX events_one_active ON events (status) WHERE status = 'active';

-- 1行 = 1地点・1観測時刻。WITHOUT ROWID + 主キーのみ（副インデックス無し）で書込み行数を1行/件に抑える。
-- 主キー重複（同一イベント・地点・観測時刻）は INSERT OR IGNORE で保存されない。
-- d: 値のある項目だけの JSON（例 {"temp":-1.2,"snow":35}）。値が無い項目はキー自体を持たない（0にしない）。
-- s: ok 以外の項目状態の JSON（例 {"precip":"missing","windDir":"calm"}）。取得失敗の行は作らない。
CREATE TABLE records (
  event_id TEXT NOT NULL,
  station_id TEXT NOT NULL,
  obs_time INTEGER NOT NULL,                     -- 気象庁の観測時刻(ms)
  d TEXT NOT NULL,
  s TEXT NOT NULL,
  PRIMARY KEY (event_id, station_id, obs_time)
) WITHOUT ROWID;
