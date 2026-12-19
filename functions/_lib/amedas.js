// 気象庁アメダス実況データの取得・正規化（Cloudflare Pages Functions 用。DOM非依存）。
// 出典（気象庁 公開JSON。認証不要）:
//   最新時刻  https://www.jma.go.jp/bosai/amedas/data/latest_time.txt        → ISO8601(+09:00) 10分ごと
//   全国一括  https://www.jma.go.jp/bosai/amedas/data/map/YYYYMMDDHHmm00.json → { "観測所番号": { 項目: [値, 品質情報] } }
// 実測のみを扱う。値を補完・推定・デモ値で埋めることはしない。取得できない項目は null。
import { STATIONS, byId } from '../../js/config/stations.js';

const BASE = 'https://www.jma.go.jp/bosai/amedas/data';
export const SLOT_MS = 600000;               // アメダスの観測更新間隔（10分）
const STALE_MIN = 30;                 // 観測時刻がこれより古ければ stale フラグ（LIVE判定自体は取得成否で決める）
export const JST_MS = 9 * 3600000;

// 要素ごとの状態:
//   ok          値あり・品質情報0
//   suspect     値あり・品質情報が0以外（値は保持、qcに生の品質情報を残す）
//   missing     観測する地点だが値が無い／null（欠測）
//   not_observed この地点では観測しない項目（地点種別・配信データに項目なし）
//   not_provided 気象庁が配信しない項目（露点・雨雪判別。本実装では算出もしない）
//   calm        風速0で風向なし（静穏）
//   unavailable 地点自体が配信データに存在しない
// 取得失敗（通信・HTTPエラー）は地点単位ではなくレスポンス全体の meta.live=false / meta.errors で表す。

// アプリ内キー → 気象庁JSONのキー
export const CORE = { temp: 'temp', precip: 'precipitation1h', snow: 'snow', humidity: 'humidity', windDir: 'windDirection', windSpeed: 'wind', pressure: 'pressure' };
export const DERIVED = ['dewpoint', 'phase'];
// 追加項目（Observation.extra）。UIの既存項目には無いが、取得可能なため値のみ保持する
const EXTRA = { precip10m: 'precipitation10m', precip3h: 'precipitation3h', precip24h: 'precipitation24h', sun1h: 'sun1h',
  snow1h: 'snow1h', snow3h: 'snow3h', snow6h: 'snow6h', snow12h: 'snow12h', snow24h: 'snow24h', visibility: 'visibility', seaLevelPressure: 'normalPressure' };

// 地点種別から「観測するはずの項目」を判定（雨=雨量のみ / 四=気温・雨・風・日照 / 官=官署）。積雪は snowCode のある地点のみ確実。
export const EXPECTED = {
  temp: st => st.type !== '雨', windDir: st => st.type !== '雨', windSpeed: st => st.type !== '雨',
  precip: () => true, humidity: st => st.type === '官', pressure: st => st.type === '官', snow: st => !!st.snowCode
};

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ttl: 秒数、または cacheTtlByStatus 形式のオブジェクト（例 {'200-299':3600,'404':30,'500-599':0}）
export async function fetchText(url, ttl) {
  const cf = typeof ttl === 'object' ? { cacheTtlByStatus: ttl, cacheEverything: true } : { cacheTtl: ttl, cacheEverything: true };
  const r = await fetch(url, { cf, signal: AbortSignal.timeout(8000) });
  if (!r.ok) { const e = new Error(`HTTP ${r.status} ${url}`); e.status = r.status; throw e; }
  return r.text();
}

export const slotName = ms => new Date(ms + JST_MS).toISOString().slice(0, 16).replace(/[-T:]/g, '') + '00';

/** 最新観測時刻と全国一括データを取得。直前スロットへ1回だけフォールバックする（公開直後の404対策）。 */
export async function fetchUpstream() {
  const errors = [];
  let latestIso, latestMs;
  try {
    latestIso = (await fetchText(`${BASE}/latest_time.txt`, 30)).trim();
    latestMs = Date.parse(latestIso);
    if (!Number.isFinite(latestMs)) throw new Error(`latest_time 形式不正: ${latestIso}`);
  } catch (e) { return { ok: false, errors: [`latest_time: ${e.message}`] }; }

  for (const t of [latestMs, latestMs - SLOT_MS]) {
    const url = `${BASE}/map/${slotName(t)}.json`;
    try {
      const data = JSON.parse(await fetchText(url, 60));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('JSON形式不正');
      return { ok: true, data, obsTime: t, latestIso, url, fellBack: t !== latestMs, errors };
    } catch (e) { errors.push(`map ${slotName(t)}: ${e.message}`); }
  }
  return { ok: false, latestIso, errors };
}

export function readEl(entry, jmaKey) {
  const a = entry && entry[jmaKey];
  if (!Array.isArray(a)) return { present: false };
  return { present: true, value: num(a[0]), qc: a[1] ?? null };
}

export function stateOf(r, expected) {
  if (!r.present) return expected ? 'missing' : 'not_observed';
  if (r.value == null) return 'missing';
  return r.qc === 0 || r.qc == null ? 'ok' : 'suspect';
}

/** 1要素のデコード（観測=map JSON も時系列=point JSON も同形式 [値, 品質情報] なので共通化）。 */
export function decode(k, entry, st) {
  const r = readEl(entry, CORE[k]);
  let value = r.present ? r.value : null, state = stateOf(r, EXPECTED[k](st));
  if (k === 'windDir' && value != null) {
    // 気象庁の風向は 0=静穏, 1..16 = 16方位（1=北北東 … 16=北）。アプリ内は度(0-360)で保持
    if (Number.isInteger(value) && value >= 1 && value <= 16) value = (value * 22.5) % 360;
    else if (value === 0) { value = null; state = 'calm'; }
    else { value = null; state = 'missing'; }
  }
  return { value, state, qc: r.present ? r.qc : null, present: r.present };
}

// lean=true: 追加項目(EXTRA)を読まない（記録用。無料枠のCPU時間節約）
export function normalizeStation(st, map, obsTime, lean = false) {
  const entry = map[st.id];
  const values = {}, elements = {}, qc = {}, extra = {};
  if (!entry) {
    for (const k of [...Object.keys(CORE), ...DERIVED]) { values[k] = null; elements[k] = 'unavailable'; }
    return { stationId: st.id, time: obsTime, source: 'amedas', status: 'no_data', values, elements, qc, extra };
  }
  for (const k of Object.keys(CORE)) {
    let d = decode(k, entry, st), from = st.id;
    // 官署など積雪観測所が別番号の地点: 配信データに積雪観測所番号のエントリがあれば採用
    if (k === 'snow' && !d.present && st.snowCode && map[st.snowCode]) { d = decode(k, map[st.snowCode], st); from = st.snowCode; }
    values[k] = d.value; elements[k] = d.state;
    if (d.present && d.qc != null) qc[k] = d.qc;
    if (k === 'snow' && from !== st.id) elements.snowFrom = from;
  }
  for (const k of DERIVED) { values[k] = null; elements[k] = 'not_provided'; }
  if (!lean) for (const [k, jk] of Object.entries(EXTRA)) { const r = readEl(entry, jk); extra[k] = r.present ? r.value : null; }

  const exp = Object.keys(CORE).filter(k => EXPECTED[k](st));
  const good = exp.filter(k => elements[k] === 'ok' || elements[k] === 'calm').length;
  const status = good === 0 ? 'no_data' : good === exp.length ? 'ok' : 'partial';
  return { stationId: st.id, time: obsTime, source: 'amedas', status, values, elements, qc, extra };
}

/** @param {string[]|null} ids 観測所番号（null/空=stations.js全地点）。 */
export async function getObservations(ids) {
  const fetchedAt = Date.now();
  const want = ids && ids.length ? [...new Set(ids)] : STATIONS.map(s => s.id);
  const unknownIds = want.filter(id => !byId[id]);
  const targets = want.filter(id => byId[id]).map(id => byId[id]);
  const meta = { source: 'amedas', isDemo: false, live: false, fetchedAt, observationTime: null, observationTimeIso: null,
    ageMin: null, stale: null, upstream: { latestTime: `${BASE}/latest_time.txt`, map: null, fellBack: false },
    counts: { requested: want.length, withData: 0, partial: 0, noData: 0, unknown: unknownIds.length }, elementCounts: {}, unknownIds, errors: [] };

  const up = await fetchUpstream();
  meta.errors.push(...up.errors);
  if (!up.ok) return { ok: false, body: { meta, observations: {} } };

  const observations = {};
  for (const st of targets) observations[st.id] = normalizeStation(st, up.data, up.obsTime);
  const obs = Object.values(observations);
  meta.counts.withData = obs.filter(o => o.status === 'ok' || o.status === 'partial').length;
  meta.counts.partial = obs.filter(o => o.status === 'partial').length;
  meta.counts.noData = obs.filter(o => o.status === 'no_data').length;
  for (const k of Object.keys(CORE)) meta.elementCounts[k] = obs.filter(o => o.elements[k] === 'ok' || o.elements[k] === 'suspect').length;
  meta.observationTime = up.obsTime;
  meta.observationTimeIso = new Date(up.obsTime).toISOString();
  meta.ageMin = Math.round((fetchedAt - up.obsTime) / 60000);
  meta.stale = meta.ageMin > STALE_MIN;
  meta.upstream.map = up.url; meta.upstream.fellBack = up.fellBack;
  // 実データを1地点以上取得できた場合のみ LIVE
  meta.live = meta.counts.withData > 0;
  if (!meta.live) meta.errors.push('配信データに対象地点の観測値がありません');
  return { ok: meta.live, body: { meta, observations } };
}

/** 指定スロットの全国一括データを1回だけ取得（未公開=404などは例外）。記録用。 */
export async function fetchMapAt(ms) {
  const data = JSON.parse(await fetchText(`${BASE}/map/${slotName(ms)}.json`, 60));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('JSON形式不正');
  return data;
}

/** 最新観測時刻(ms)のみ取得（時系列グリッドの終端に使う） */
export async function fetchLatestTime() {
  const iso = (await fetchText(`${BASE}/latest_time.txt`, 30)).trim(), ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new Error(`latest_time 形式不正: ${iso}`);
  return ms;
}
export const AMEDAS_BASE = BASE;
