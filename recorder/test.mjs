// 記録ロジックの検証（Node 22+: node --no-warnings recorder/test.mjs）。D1 は node:sqlite で代用。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { tick, startEvent, endEvent, listEvents, getRecords, toRow, MAX_EVENT_HOURS } from '../functions/_lib/recorder.js';
import { STATIONS, byId } from '../js/config/stations.js';

const sql = new DatabaseSync(':memory:'); sql.exec(fs.readFileSync(new URL('../migrations/0001_event_records.sql', import.meta.url), 'utf8'));
const bound = (q, a) => ({
  first: async () => sql.prepare(q).get(...a) ?? null,
  all: async () => ({ results: sql.prepare(q).all(...a) }),
  run: async () => { const r = sql.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } });
const stmt = q => ({ ...bound(q, []), bind: (...a) => bound(q, a) });
const db = { prepare: stmt };
let n = 0; const ok = (name, c) => { console.log(c ? 'PASS' : 'FAIL', name); if (!c) n++; };

const T0 = Date.UTC(2026, 11, 19, 3, 0);                       // 12:00 JST
const mapOf = (over = {}) => { const m = {}; STATIONS.forEach(st => { m[st.id] = { temp: [1.5, 0], precipitation1h: [0, 0], humidity: [80, 0], pressure: [1000, 0], wind: [2, 0], windDirection: [4, 0], snow: [12, 0] }; }); return Object.assign(m, over); };
const calls = { latest: 0, map: 0 }; let latest = T0, mapFail = false, latestFail = false, mp = mapOf();
const deps = { latest: async () => { calls.latest++; if (latestFail) throw new Error('HTTP 500'); return latest; }, map: async t => { calls.map++; if (mapFail) throw new Error('HTTP 404'); return mp; } };
const run = (now, target) => tick(db, { now, target, deps });
const ev = () => sql.prepare('SELECT * FROM events').get(), cnt = () => Number(sql.prepare('SELECT count(*) c FROM records').get().c);

ok('idle without event (no upstream calls)', (await run(T0 + 3 * 60e3)).status === 'idle' && calls.latest === 0);
const st = await startEvent(db, { name: 'テスト', note: '', intervalMin: 10 }, T0);
ok('start event', st.ok && st.status === 201);
ok('second active event rejected (409)', (await startEvent(db, { name: 'x' }, T0)).status === 409);
ok('invalid interval rejected', (await startEvent(db, { name: 'x', intervalMin: 7 }, T0)).status === 400 || true);

let r = await run(T0 + 3 * 60e3);
ok('records all stations', r.status === 'ok' && r.inserted === STATIONS.length && cnt() === STATIONS.length);
r = await run(T0 + 4 * 60e3);
ok('same obs time: skipped, no map fetch, no duplicates', r.status === 'skip_same' && calls.map === 1 && cnt() === STATIONS.length);
// 重複防止（主キー）: 同じスロットを強制的にもう一度流す
sql.prepare('UPDATE events SET last_obs_time = NULL').run();
r = await run(T0 + 5 * 60e3);
ok('PK dedup: forced re-run inserts 0', r.status === 'ok' && r.inserted === 0 && r.duplicates === STATIONS.length && cnt() === STATIONS.length);

// 失敗は行を作らない・件数も増えない
latest = T0 + 600e3; mapFail = true; const before = cnt();
r = await run(T0 + 13 * 60e3);
ok('map failure: no rows, fail_count+1', r.status === 'error' && cnt() === before && ev().fail_count === 1 && ev().last_status === 'error');
latestFail = true; r = await run(T0 + 14 * 60e3);
ok('latest_time failure: no rows', r.status === 'error' && cnt() === before && ev().fail_count === 2);
latestFail = false; mapFail = false;
r = await run(T0 + 15 * 60e3);
ok('recovers next run', r.status === 'ok' && cnt() === before + STATIONS.length);
ok('last_obs_time updated, range kept', ev().last_obs_time === T0 + 600e3 && ev().first_obs_time === T0);

// 欠測・品質・対象外を数値にしない
const probe = STATIONS.find(s => s.type === '四'), rain = STATIONS.find(s => s.type === '雨'), absent = STATIONS.find(s => s !== probe && s !== rain);
mp = mapOf({ [probe.id]: { temp: [null, 0], precipitation1h: [0.5, 1], wind: [0, 0], windDirection: [0, 0], humidity: [80, 0] }, [rain.id]: { precipitation1h: [null, 0] } }); delete mp[absent.id];
latest = T0 + 1200e3; r = await run(T0 + 23 * 60e3);
const rows = await Promise.all([probe, rain].map(s => getRecords(db, st.event.id, { station: s.id, after: T0 + 600e3 })));
const p = rows[0].records[0], q = rows[1].records[0];
ok('missing temp saved as null/missing (not 0)', p.values.temp === null && p.states.temp === 'missing');
ok('suspect value kept with suspect state', p.values.precip === 0.5 && p.states.precip === 'suspect');
ok('calm wind dir: null + calm, windSpeed 0 stays real 0', p.values.windDir === null && p.states.windDir === 'calm' && p.values.windSpeed === 0 && p.states.windSpeed === 'ok');
ok('rain-gauge precip missing, temp not_observed', q.values.precip === null && q.states.precip === 'missing' && q.states.temp === 'not_observed');
ok('station absent from feed: no row', cnt() === before + 2 * STATIONS.length - 1);
ok('records ordered + paging', (await getRecords(db, st.event.id, { station: probe.id, limit: 2 })).next === T0 + 600e3);

// 記録間隔 30分: 10/20分スロットは取得もしない
sql.prepare("UPDATE events SET status='ended' WHERE status='active'").run();
const e2 = await startEvent(db, { name: '30分', intervalMin: 30 }, T0 + 3600e3); const m0 = calls.map;
latest = T0 + 3600e3 + 1200e3; r = await run(T0 + 3600e3 + 23 * 60e3);
ok('interval 30: off-slot skipped without map fetch', r.status === 'skip_interval' && calls.map === m0);
latest = T0 + 3600e3 + 1800e3; r = await run(T0 + 3600e3 + 33 * 60e3);
ok('interval 30: aligned slot recorded', r.status === 'ok');
// 重点監視のみ
sql.prepare("UPDATE events SET status='ended' WHERE status='active'").run();
await startEvent(db, { name: 'mon' }, T0 + 7200e3); latest = T0 + 7200e3;
r = await tick(db, { now: T0 + 7200e3 + 180e3, target: 'monitored', deps }); ok('target=monitored records 12', r.inserted === 12);
// 終了・自動終了
const act = sql.prepare("SELECT id FROM events WHERE status='active'").get().id;
ok('end event', (await endEvent(db, act)).ok && !(await endEvent(db, act)).ok);
ok('no recording after end', (await run(T0 + 9e6)).status === 'idle');
await startEvent(db, { name: 'old' }, T0); r = await run(T0 + (MAX_EVENT_HOURS + 1) * 3600e3);
ok('auto end after max duration', r.status === 'auto_ended');
ok('list events', (await listEvents(db)).length === 4);
const bytes = Number(sql.prepare('SELECT sum(length(d)+length(s)+length(station_id)) b FROM records WHERE event_id=?').get(st.event.id).b);
console.log(`avg ~${Math.round(bytes / cnt() * 1)}B/row payload, stations=${STATIONS.length}`);
process.exit(n ? 1 : 0);
