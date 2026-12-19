// 降雪イベントの観測記録（D1）。DOM非依存。Pages Functions（開始/終了/参照）と Cron Worker（定期記録）で共有。
// 方針: 実測のみ保存。取得失敗の回は行を作らない（0や空値で埋めない）。欠測・対象外などは状態として保存する。
import { STATIONS, MONITORED } from '../../js/config/stations.js';
import { CORE, SLOT_MS, fetchLatestTime, fetchMapAt, normalizeStation } from './amedas.js';

export const INTERVALS = [10, 20, 30, 60];        // 記録間隔(分)
export const MAX_EVENT_HOURS = 168;               // 終了し忘れ防止: 7日で自動終了
const KEYS = Object.keys(CORE);
const targetsOf = t => (t === 'monitored' ? MONITORED : STATIONS);
const eligible = (ms, intervalMin) => (ms / 60000) % intervalMin === 0;

/** 1地点の保存行 [stationId, d, s]。値のある項目だけ d、ok 以外の状態を s。地点が配信に無ければ null（行を作らない）。 */
export function toRow(st, map, obsTime) {
  const o = normalizeStation(st, map, obsTime, true);
  if (KEYS.every(k => o.elements[k] === 'unavailable')) return null;
  const d = {}, s = {};
  for (const k of KEYS) {
    const state = o.elements[k], v = o.values[k];
    if (state === 'ok' && v != null) d[k] = v;
    else if (state === 'suspect' && v != null) { d[k] = v; s[k] = 'suspect'; }
    else s[k] = state === 'ok' ? 'missing' : state;   // 値が無いのに ok は有り得ない: 欠測として保存
  }
  return [st.id, d, s];
}

const INSERT = `INSERT OR IGNORE INTO records (event_id, station_id, obs_time, d, s)
  SELECT ?1, json_extract(value, '$[0]'), ?2, json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?3)`;

/**
 * Cron から10分ごとに呼ぶ。進行中イベントが無ければ D1 を1回読むだけで終わる。
 * 無料枠: 1回あたり D1クエリ最大3回・サブリクエスト最大3回（latest_time, map, 前スロット再試行）。
 * @param deps テスト用の差し替え {latest, map}
 */
export async function tick(db, { now = Date.now(), target = 'all', deps = {} } = {}) {
  const latestFn = deps.latest || fetchLatestTime, mapFn = deps.map || fetchMapAt;
  const ev = await db.prepare(`SELECT * FROM events WHERE status = 'active' LIMIT 1`).first();
  if (!ev) return { status: 'idle' };
  if (now - ev.started_at > MAX_EVENT_HOURS * 3600000) {
    await db.prepare(`UPDATE events SET status='ended', ended_at=?1, end_reason='auto_max_duration' WHERE id=?2 AND status='active'`).bind(now, ev.id).run();
    return { status: 'auto_ended', id: ev.id };
  }
  const finish = (status, error, extra = {}) => db.prepare(
    `UPDATE events SET last_run_at=?1, last_status=?2, last_error=?3, run_count=run_count+1, fail_count=fail_count+?4,
       last_obs_time=COALESCE(?5, last_obs_time), first_obs_time=COALESCE(first_obs_time, ?5), record_count=record_count+?6 WHERE id=?7`)
    .bind(now, status, error ?? null, status === 'error' ? 1 : 0, extra.obsTime ?? null, extra.inserted ?? 0, ev.id).run();

  let latest;
  try { latest = await latestFn(); } catch (e) { await finish('error', `latest_time: ${e.message}`); return { status: 'error' }; }
  if (ev.last_obs_time != null && latest <= ev.last_obs_time) { await finish('skip_same'); return { status: 'skip_same' }; }   // 同じ観測時刻は取得も保存もしない
  // 候補: 最新スロット、未取得なら直前スロット（公開直後の404対策）。記録間隔に合い、イベント開始の10分前以降の観測だけ。
  const cands = [latest, latest - SLOT_MS].filter(t => (ev.last_obs_time == null || t > ev.last_obs_time) && t > ev.started_at - SLOT_MS && eligible(t, ev.interval_min));
  if (!cands.length) { await finish('skip_interval'); return { status: 'skip_interval' }; }

  let map = null, obsTime = null; const errs = [];
  for (const t of cands) { try { map = await mapFn(t); obsTime = t; break; } catch (e) { errs.push(`map ${t}: ${e.message}`); } }
  if (!map) { await finish('error', errs.join(' / ')); return { status: 'error', errors: errs }; }   // 取得失敗: 行は作らない

  const rows = targetsOf(target).map(st => toRow(st, map, obsTime)).filter(Boolean);
  if (!rows.length) { await finish('error', '配信データに対象地点の観測値がありません'); return { status: 'error' }; }
  const r = await db.prepare(INSERT).bind(ev.id, obsTime, JSON.stringify(rows)).run();
  const inserted = r.meta?.changes ?? 0;
  await finish('ok', null, { obsTime, inserted });
  return { status: 'ok', obsTime, inserted, duplicates: rows.length - inserted };
}

// ---- イベント管理・参照（Pages Functions から使用） ----
const EV_COLS = 'id,name,note,status,interval_min,started_at,ended_at,end_reason,first_obs_time,last_obs_time,last_run_at,last_status,last_error,run_count,fail_count,record_count';
export const listEvents = async (db, limit = 30) =>
  (await db.prepare(`SELECT ${EV_COLS} FROM events ORDER BY started_at DESC LIMIT ?1`).bind(limit).all()).results;

export async function startEvent(db, { name, note, intervalMin }, now = Date.now()) {
  name = String(name ?? '').trim().slice(0, 40) || '降雪イベント'; note = String(note ?? '').trim().slice(0, 80);
  intervalMin = +intervalMin || 10;
  if (!INTERVALS.includes(intervalMin)) return { ok: false, status: 400, error: `intervalMin must be one of ${INTERVALS.join(',')}` };
  const id = 'ev' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  try { await db.prepare(`INSERT INTO events (id,name,note,status,interval_min,started_at) VALUES (?1,?2,?3,'active',?4,?5)`).bind(id, name, note, intervalMin, now).run(); }
  catch (e) { return /UNIQUE/i.test(String(e.message)) ? { ok: false, status: 409, error: 'active_event_exists' } : Promise.reject(e); }
  return { ok: true, status: 201, event: { id, name, note, status: 'active', interval_min: intervalMin, started_at: now } };
}

export async function endEvent(db, id, now = Date.now()) {
  const r = await db.prepare(`UPDATE events SET status='ended', ended_at=?1, end_reason='manual' WHERE id=?2 AND status='active'`).bind(now, id).run();
  return (r.meta?.changes ?? 0) ? { ok: true, status: 200 } : { ok: false, status: 404, error: 'no_such_active_event' };
}

export const MAX_PAGE = 500;
/** 地点別の記録（観測時刻の昇順）。after=この観測時刻より後。値は null=値なし（0ではない）、state で理由を返す。 */
export async function getRecords(db, id, { station, after = 0, limit = 200 }) {
  limit = Math.min(Math.max(+limit || 200, 1), MAX_PAGE);
  const rs = (await db.prepare(`SELECT obs_time, d, s FROM records WHERE event_id=?1 AND station_id=?2 AND obs_time>?3 ORDER BY obs_time LIMIT ?4`)
    .bind(id, station, +after || 0, limit).all()).results;
  const records = rs.map(r => {
    const d = JSON.parse(r.d), s = JSON.parse(r.s), values = {}, states = {};
    for (const k of KEYS) { values[k] = d[k] ?? null; states[k] = s[k] ?? (values[k] == null ? 'missing' : 'ok'); }
    return { obsTime: r.obs_time, values, states };
  });
  return { records, next: rs.length === limit ? rs[rs.length - 1].obs_time : null };
}
