import { hm } from './common.js';
import { STATE, pointState } from './status.js';
export function drawChart(cv, pts, o = {}) {
  const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1; cv.width = w * dpr; cv.height = h * dpr;
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const L = 36, R = 8, T = 8, B = 18, pw = w - L - R, ph = h - T - B;
  // 正常値(ok / 状態なし)のみ線・棒・目盛りに使う。suspect は正常値として扱わず ○ で別描画。欠測は 0 にせず途切れさせる。
  const okp = p => p.v != null && (!p.s || p.s === 'ok'), sus = p => p.v != null && p.s === 'suspect';
  const base = pts.filter(okp), vs = (base.length ? base : pts.filter(sus)).map(p => p.v);
  c.font = '10px ui-monospace,Menlo,monospace';
  if (!vs.length) {   // 実測値なし: 取得状況に応じた理由を表示（呼び出し側が o.empty で渡す）
    const e = o.empty || { title: 'データなし' }; c.textAlign = 'left';
    c.fillStyle = e.color || '#7b868d'; c.font = '700 13px ui-monospace,Menlo,monospace'; c.fillText(e.title, L, h / 2 - (e.sub ? 6 : 0));
    if (e.sub) { c.font = '10px ui-monospace,Menlo,monospace'; c.fillStyle = '#7b868d'; c.fillText(e.sub, L, h / 2 + 12); }
    return;
  }
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (o.ticks) { lo = o.ticks[0]; hi = o.ticks[o.ticks.length - 1]; }
  else { if (hi - lo < 1) { lo -= .5; hi += .5; } const m = (hi - lo) * .1; lo -= m; hi += m; if (o.zero) { lo = 0; hi = Math.max(hi, 1); } }
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, X = t => L + (t - t0) / (t1 - t0 || 1) * pw, Y = v => T + (1 - (v - lo) / (hi - lo)) * ph;
  const ticks = o.ticks || [0, 1, 2, 3].map(i => lo + (hi - lo) * i / 3);
  c.strokeStyle = '#232a30'; c.fillStyle = '#7b868d'; c.lineWidth = 1; c.textAlign = 'right';
  ticks.forEach(v => { const y = Y(v); c.beginPath(); c.moveTo(L, y); c.lineTo(w - R, y); c.stroke(); c.fillText(o.yfmt ? o.yfmt(v) : (Math.abs(hi - lo) < 5 ? v.toFixed(1) : Math.round(v)), L - 4, y + 3); });
  c.textAlign = 'center'; for (let i = 0; i <= 4; i++) { const t = t0 + (t1 - t0) * i / 4; c.fillText(hm(t), Math.min(w - 16, Math.max(L + 10, X(t))), h - 4); }
  const col = o.color || '#4dd0e1'; c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1.6;
  if (o.bars) { const bw = Math.max(1, pw / pts.length * .8); pts.forEach(p => { if (okp(p)) c.fillRect(X(p.t) - bw / 2, Y(p.v), bw, Y(lo) - Y(p.v)); }); }
  else { c.beginPath(); let st = false, prev = null; pts.forEach(p => { if (!okp(p)) { st = false; return; } const x = X(p.t), y = Y(p.v);
      if (!st) { c.moveTo(x, y); st = true; } else { if (o.step) c.lineTo(x, prev); c.lineTo(x, y); } prev = y; }); c.stroke(); }
  if (o.cursor != null && pts[o.cursor]) { const p = pts[o.cursor], x = X(p.t); c.strokeStyle = '#d7dde1'; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(x, T); c.lineTo(x, T + ph); c.stroke(); c.setLineDash([]);
    if (p.v != null) { c.fillStyle = '#fff'; c.beginPath(); c.arc(x, Y(p.v), 3, 0, 7); c.fill(); } }
  pts.forEach(p => { if (sus(p)) { const x = X(p.t), y = Math.min(T + ph, Math.max(T, Y(p.v))); c.strokeStyle = STATE.suspect.color; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 3.2, 0, 7); c.stroke(); } });
  // 状態帯: 正常以外の点を色分け（欠測=灰 / 疑い=黄 / 静穏=青灰 / 取得失敗=赤）
  const sw = Math.max(2, pw / Math.max(1, pts.length - 1));
  pts.forEach(p => { const k = pointState(p); if (k !== 'ok' && (p.s || p.v == null)) { c.fillStyle = STATE[k].color; c.fillRect(X(p.t) - sw / 2, T + ph + 1, sw, 3); } });
  if (o.demo) { c.textAlign = 'right'; c.fillStyle = 'rgba(255,213,79,.55)'; c.fillText('DEMO DATA', w - R - 2, T + 10); }
}
