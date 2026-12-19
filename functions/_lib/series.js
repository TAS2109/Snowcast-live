// 気象庁アメダスの10分値時系列（地点別）。
// 出典: https://www.jma.go.jp/bosai/amedas/data/point/{観測所番号}/{YYYYMMDD}_{HH}.json
//   HH は JST の3時間区切り(00,03,…,21)。1ファイル={ "YYYYMMDDHHmmss(JST)": { 項目:[値,品質情報], … } }（10分ごと）。
//   公開期間は約9日（第三者情報。範囲外・未公開は404 → 欠測扱い）。実測のみ。補間・推定・デモ値は一切入れない。
import { byId } from '../../js/config/stations.js';
import { CORE, DERIVED, AMEDAS_BASE, JST_MS, SLOT_MS, slotName, decode, fetchText, fetchLatestTime } from './amedas.js';

const H3 = 3 * 3600000;
export const MAX_HOURS = 72;             // 3hブロック最大約26本 → 無料枠のサブリクエスト上限(50)内
export const STEPS = [10, 20, 30, 60];   // 分

const blockStart = ms => Math.floor((ms + JST_MS) / H3) * H3 - JST_MS;
function blockUrl(id, bs) {
  const s = new Date(bs + JST_MS).toISOString();
  return `${AMEDAS_BASE}/point/${id}/${s.slice(0, 10).replace(/-/g, '')}_${String(Math.floor(+s.slice(11, 13) / 3) * 3).padStart(2, '0')}.json`;
}

/**
 * @returns {{ok:boolean,status:number,body:object}}
 * points = [{t(ms), v:number|null, s:状態}] を時刻昇順・等間隔で返す（欠測も v:null で残す）。
 * s: ok | suspect(品質情報≠0, 値は保持) | missing(欠測・ファイル無し) | not_observed | not_provided | calm | fetch_error(取得失敗)
 */
export async function getSeries(id, element, hours, stepMin) {
  const st = byId[id], fetchedAt = Date.now();
  const meta = { source: 'amedas', isDemo: false, live: false, stationId: st?.id ?? id, element, hours, stepMin, fetchedAt,
    start: null, end: null, observationTime: null, coverage: {}, blocks: { requested: 0, ok: 0, notFound: 0, failed: 0 }, errors: [] };
  const fail = (status, error) => ({ ok: false, status, body: { meta: { ...meta, errors: [...meta.errors, error] }, points: [] } });
  if (!st) return fail(400, 'unknown_station');
  if (!(element in CORE) && !DERIVED.includes(element)) return fail(400, 'unknown_element');

  let end;
  try { end = await fetchLatestTime(); } catch (e) { return fail(502, `latest_time: ${e.message}`); }
  const start = end - hours * 3600000;
  meta.start = start; meta.end = end; meta.observationTime = end;
  const grid = []; for (let t = start; t <= end; t += stepMin * 60000) grid.push(t);

  // 気象庁が配信しない項目 / 雨量のみの地点が観測しない項目は取得せず、状態だけ返す（サブリクエスト節約）
  const fixed = DERIVED.includes(element) ? 'not_provided'
    : st.type === '雨' && element !== 'precip' && element !== 'snow' ? 'not_observed' : null;
  let state = {};
  if (fixed) grid.forEach(t => { state[t] = { v: null, s: fixed }; });
  else {
    const bs = []; for (let b = blockStart(start); b <= blockStart(end); b += H3) bs.push(b);
    meta.blocks.requested = bs.length;
    const res = await Promise.allSettled(bs.map(b => {
      // 完了済みブロックは長めにキャッシュ、進行中ブロックは短く。404/5xxは短く/しない
      const done = b + H3 <= end, ttl = { '200-299': done ? 3600 : 60, '404': 30, '500-599': 0 };
      return fetchText(blockUrl(st.id, b), ttl).then(JSON.parse);
    }));
    const data = {}, failedBlocks = new Set();
    res.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') { Object.assign(data, r.value); meta.blocks.ok++; }
      else if (r.status === 'rejected' && r.reason?.status === 404) meta.blocks.notFound++;
      else { meta.blocks.failed++; failedBlocks.add(bs[i]); meta.errors.push(`${blockUrl(st.id, bs[i]).split('/point/')[1]}: ${r.reason?.message ?? '形式不正'}`); }
    });
    if (meta.blocks.failed === bs.length) return fail(502, '全ブロックの取得に失敗');
    for (const t of grid) {
      const entry = data[slotName(t)];
      if (entry) { const d = decode(element, entry, st); state[t] = { v: d.value, s: d.state }; }
      else state[t] = { v: null, s: failedBlocks.has(blockStart(t)) ? 'fetch_error' : 'missing' };
    }
  }
  const points = grid.map(t => ({ t, v: state[t].v, s: state[t].s }));
  for (const p of points) meta.coverage[p.s] = (meta.coverage[p.s] || 0) + 1;
  meta.coverage.points = points.length;
  const have = points.filter(p => p.v != null);
  meta.firstObservedAt = have[0]?.t ?? null; meta.lastObservedAt = have[have.length - 1]?.t ?? null;
  // 実測値が1点以上取得できた場合のみ LIVE
  meta.live = have.length > 0;
  return { ok: true, status: 200, body: { meta, points } };
}
