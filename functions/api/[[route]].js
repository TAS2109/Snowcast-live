// Cloudflare Pages Functions。ルート: observations / series（気象庁アメダス実況・時系列） / events（降雪イベント記録: D1。開始・終了は管理トークン必須） / forecasts / radar（未実装=501）
import { getObservations } from '../_lib/amedas.js';
import { getSeries, MAX_HOURS, STEPS } from '../_lib/series.js';
import { listEvents, startEvent, endEvent, getRecords } from '../_lib/recorder.js';
import { byId } from '../../js/config/stations.js';

const json = (body, status, cache) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache } });

// 成功時のみ60秒キャッシュ（気象庁の更新は10分間隔。無料枠のサブリクエスト/CPUを節約）。失敗はキャッシュしない
async function cached(request, waitUntil, produce) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) { const hit = await cache.match(request); if (hit) return hit; }
  const { ok, status, body } = await produce();
  const res = json(body, status ?? (ok ? 200 : 502), ok ? 'public, max-age=60' : 'no-store');
  if (ok && cache) waitUntil(cache.put(request, res.clone()));
  return res;
}

const observations = (request, waitUntil) => cached(request, waitUntil, async () => {
  const ids = (new URL(request.url).searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean);
  return getObservations(ids);
});

// GET /api/series?id=44132&el=temp&hours=24&step=10
const series = (request, waitUntil) => cached(request, waitUntil, async () => {
  const q = new URL(request.url).searchParams, hours = +(q.get('hours') || 24), step = +(q.get('step') || 10);
  const bad = e => ({ ok: false, status: 400, body: { error: e } });
  if (!q.get('id') || !q.get('el')) return bad('id and el are required');
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) return bad(`hours must be 1-${MAX_HOURS}`);
  if (!STEPS.includes(step)) return bad(`step must be one of ${STEPS.join(',')}`);
  return getSeries(q.get('id'), q.get('el'), hours, step);
});

// ---- events（D1 バインディング DB と、書込み用の管理トークン EVENT_ADMIN_TOKEN が必要） ----
const safeEq = (a, b) => { let r = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return r === 0; };
const authorized = (request, env) => safeEq((request.headers.get('authorization') || '').replace(/^Bearer /, ''), env.EVENT_ADMIN_TOKEN || '');
const out = (r, ok = {}) => r.ok ? json({ ...ok, ...(r.event ? { event: r.event } : {}) }, r.status, 'no-store') : json({ error: r.error }, r.status, 'no-store');

async function events(request, env, parts) {
  if (!env.DB) return json({ error: 'db_not_configured' }, 503, 'no-store');
  const [, id, sub] = parts, q = new URL(request.url).searchParams;
  if (request.method === 'GET') {
    if (!id) return json({ events: await listEvents(env.DB) }, 200, 'no-store');
    if (sub === 'records') {
      if (!byId[q.get('station')]) return json({ error: 'station is required (known station id)' }, 400, 'no-store');
      return json(await getRecords(env.DB, id, { station: q.get('station'), after: q.get('after'), limit: q.get('limit') }), 200, 'public, max-age=30');
    }
    return json({ error: 'not_found' }, 404, 'no-store');
  }
  if (!env.EVENT_ADMIN_TOKEN) return json({ error: 'admin_token_not_configured' }, 503, 'no-store');
  if (!authorized(request, env)) return json({ error: 'unauthorized' }, 401, 'no-store');
  if (request.method === 'POST' && !id) {
    const body = await request.json().catch(() => ({}));
    return out(await startEvent(env.DB, body));
  }
  if (request.method === 'POST' && id && sub === 'end') return out(await endEvent(env.DB, id));
  return json({ error: 'not_found' }, 404, 'no-store');
}

export async function onRequest({ request, params, waitUntil, env }) {
  const parts = [].concat(params.route ?? []), route = parts[0];
  if (route === 'events') {
    try { return await events(request, env, parts); }
    catch (e) { return json({ error: 'events_failed', message: String(e.message || e) }, 500, 'no-store'); }
  }
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, 'no-store');
  if (route === 'observations') return observations(request, waitUntil);
  if (route === 'series') return series(request, waitUntil);
  return json({ error: 'not_implemented', route }, 501, 'no-store');
}
