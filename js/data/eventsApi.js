// 降雪イベント記録API（/api/events。D1）。実データ時のみ使用（デモは端末内 storage.js のまま。サーバーへは何も送らない）。
// 開始・終了は管理トークン（Pages の環境変数 EVENT_ADMIN_TOKEN）が必要。トークンはこの端末の localStorage にのみ保存。
import { CONFIG } from '../config/app.js';
const TK = 'snowcast.adminToken.v1';
const tok = { get() { try { return localStorage.getItem(TK) || ''; } catch { return ''; } }, set(v) { try { localStorage.setItem(TK, v); } catch {} }, clear() { try { localStorage.removeItem(TK); } catch {} } };
async function call(path, { method = 'GET', body, auth } = {}) {
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...(auth ? { authorization: 'Bearer ' + auth } : {}) };
  const r = await fetch(CONFIG.apiBase + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `API ${r.status}`); e.code = j.error; e.status = r.status; throw e; }
  return j;
}
export const eventsApi = {
  list: async () => (await call('/events')).events,
  start: (b, token) => call('/events', { method: 'POST', body: b, auth: token }),
  end: (id, token) => call(`/events/${encodeURIComponent(id)}/end`, { method: 'POST', auth: token }),
  recordsUrl: (id, station) => `${CONFIG.apiBase}/events/${encodeURIComponent(id)}/records?station=${encodeURIComponent(station)}`,
  token: tok
};
