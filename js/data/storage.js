// ユーザー入力データ（独自予測・イベント）の保存。localStorage（将来はAPI/KVへ差し替え可）。
const K = { uf: 'snowcast.userForecasts.v1', ev: 'snowcast.events.v1' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const userForecasts = {
  get: id => load(K.uf, {})[id] || null,
  set(id, f) { const a = load(K.uf, {}); a[id] = f; save(K.uf, a); },
  clear(id) { const a = load(K.uf, {}); delete a[id]; save(K.uf, a); }
};
export const events = {
  list: () => load(K.ev, []),
  active() { return this.list().find(e => e.status === 'active') || null; },
  declare({ name, note }) { const a = this.list(); if (a.some(e => e.status === 'active')) return null;
    const e = { id: 'ev' + Date.now(), name, note, status: 'active', declaredAt: Date.now(), endedAt: null, summary: null }; a.unshift(e); save(K.ev, a); return e; },
  end(id, summary) { const a = this.list(), e = a.find(x => x.id === id); if (e) { e.status = 'ended'; e.endedAt = Date.now(); e.summary = summary; save(K.ev, a); } }
};
