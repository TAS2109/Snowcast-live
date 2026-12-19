import { MONITORED } from '../config/stations.js';
import { events } from '../data/storage.js';
import { eventsApi } from '../data/eventsApi.js';
import { $, fmtT } from './common.js';
import { liveTag } from './status.js';
const dur = ms => { const m = Math.floor(ms / 60000); return `${Math.floor(m / 60)}時間${String(m % 60).padStart(2, '0')}分`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RUN = { ok: '記録成功', skip_same: '新しい観測なし', skip_interval: '記録間隔の対象外', error: '取得失敗（この回は未記録）' };
const ERR = { db_not_configured: '記録用データベース(D1)が未接続です（README参照）', admin_token_not_configured: '管理トークンが未設定です（README参照）',
  unauthorized: '管理トークンが違います', active_event_exists: 'すでに進行中のイベントがあります' };
export function init(ctx) {
  const { store, provider } = ctx; let arm = false, srv = { events: [], err: null }, busy = false;
  const demo = provider.isDemo;
  $('#evName').value = `降雪イベント ${new Date().toLocaleDateString('sv-SE')}`;
  $('#evIntRow').hidden = demo;
  $('#evInt').innerHTML = [10, 20, 30, 60].map(m => `<option value="${m}">${m}分${m === 10 ? '（気象庁の更新間隔）' : ''}</option>`).join('');
  const msg = t => { $('#evMsg').textContent = t || ''; };
  // 実データ時: イベントはサーバー(D1)が持つ。ブラウザを閉じても Cron Worker が記録を続ける。
  async function load() { try { srv = { events: await eventsApi.list(), err: null }; } catch (e) { srv = { events: srv.events, err: ERR[e.code] || '記録状態を取得できません' }; } render(); }
  async function act(fn) {   // 管理トークンが必要な操作
    if (busy) return; busy = true;
    try {
      let t = eventsApi.token.get() || (prompt('管理トークンを入力してください（この端末にのみ保存されます）') || '').trim();
      if (!t) return msg('管理トークンが必要です');
      try { await fn(t); eventsApi.token.set(t); msg(''); }
      catch (e) { if (e.status === 401) eventsApi.token.clear(); msg(ERR[e.code] || `失敗: ${e.message}`); }
      await load();
    } finally { busy = false; }
  }
  $('#evDeclare').onclick = () => {
    const name = $('#evName').value.trim() || '降雪イベント', note = $('#evNote').value.trim();
    if (demo) { events.declare({ name, note }); $('#evNote').value = ''; return render(); }
    act(async t => { await eventsApi.start({ name, note, intervalMin: +$('#evInt').value }, t); $('#evNote').value = ''; });
  };
  $('#evStatus').onclick = e => { if (e.target.id !== 'evEnd') return;
    if (!arm) { arm = true; e.target.textContent = 'もう一度押すと終了します'; return; }
    arm = false;
    if (demo) { const ev = events.active(); if (ev) events.end(ev.id, summary()); return render(); }
    const a = srv.events.find(x => x.status === 'active'); if (a) act(t => eventsApi.end(a.id, t)); };
  function summary() { const o = store.get().obs; let best = null;
    MONITORED.forEach(st => { const ob = o[st.id], v = ob?.elements?.snow === 'suspect' ? null : ob?.values.snow; if (v != null && (!best || v > best.cm)) best = { cm: v, station: st.name }; });
    return best && { maxSnowCm: best.cm, station: best.station, isDemo: provider.isDemo }; }
  function renderDemo() {
    const ev = events.active(), s = summary();
    document.querySelector('[data-view=event]').classList.toggle('live', !!ev);
    $('#evForm').style.display = ev ? 'none' : '';
    $('#evStatus').innerHTML = ev ? `<div class="ttl">ステータス</div><div><b style="color:#ff8a80">● 降雪イベント進行中</b> <span class="badge demo">DEMO</span></div><div style="margin:4px 0"><b>${esc(ev.name)}</b></div>
      <div class="tbl"><div class="r"><span>宣言</span><span>${fmtT(ev.declaredAt)}</span></div><div class="r"><span>経過</span><span>${dur(Date.now() - ev.declaredAt)}</span></div>
      <div class="r"><span>主要地点の最大積雪深</span><span>${s ? s.station + ' ' + s.maxSnowCm + 'cm' : '--'} ${liveTag(provider, undefined, false)}</span></div></div>
      <div class="note">デモ表示です。この端末内のみで、観測記録は保存されません。</div>
      <button id="evEnd" class="btn danger" style="margin-top:8px">イベント終了</button>`
      : `<div class="ttl">ステータス</div><div><b>待機中</b>（イベント未宣言）</div>`;
    const h = events.list().filter(e => e.status === 'ended').slice(0, 10);
    $('#evHistory').innerHTML = h.length ? h.map(e => `<div class="r"><span>${esc(e.name)}<br><small style="color:var(--mute)">${fmtT(e.declaredAt)} · ${dur(e.endedAt - e.declaredAt)}</small></span><span>${e.summary ? e.summary.station + ' ' + e.summary.maxSnowCm + 'cm (DEMO)' : '--'}</span></div>`).join('') : '<div class="ttl">履歴なし</div>';
  }
  function renderLive() {
    const a = srv.events.find(e => e.status === 'active'), sid = store.get().stationId;
    document.querySelector('[data-view=event]').classList.toggle('live', !!a);
    $('#evForm').style.display = a ? 'none' : '';
    const err = srv.err ? `<div class="note"><span class="e" style="color:#ff5252">${esc(srv.err)}</span></div>` : '';
    $('#evStatus').innerHTML = a ? `<div class="ttl">ステータス</div><div><b style="color:#ff8a80">● 降雪イベント進行中・記録中</b></div><div style="margin:4px 0"><b>${esc(a.name)}</b></div>
      <div class="tbl"><div class="r"><span>開始</span><span>${fmtT(a.started_at)}（${dur(Date.now() - a.started_at)}）</span></div>
      <div class="r"><span>記録間隔</span><span>${a.interval_min}分</span></div>
      <div class="r"><span>記録済み 観測時刻</span><span>${a.last_obs_time ? fmtT(a.last_obs_time) + ' JST' : 'まだありません'}</span></div>
      <div class="r"><span>最終処理（取得）</span><span>${a.last_run_at ? fmtT(a.last_run_at) : '--'}</span></div>
      <div class="r"><span>直近の結果</span><span style="${a.last_status === 'error' ? 'color:#ff5252' : ''}">${RUN[a.last_status] || '初回待ち'}</span></div>
      <div class="r"><span>保存件数 / 失敗回数</span><span>${a.record_count}件 / ${a.fail_count}回</span></div></div>
      ${a.last_error ? `<div class="note">${esc(a.last_error)}</div>` : ''}
      <div class="note">ブラウザを閉じても記録は続きます。未取得の回は欠測であり、0 では保存されません。</div>${err}
      <button id="evEnd" class="btn danger" style="margin-top:8px">イベント終了</button>`
      : `<div class="ttl">ステータス</div><div><b>待機中</b>（イベント未宣言）</div>${err}`;
    const h = srv.events.filter(e => e.status === 'ended').slice(0, 10);
    $('#evHistory').innerHTML = h.length ? h.map(e => `<div class="r"><span>${esc(e.name)}<br><small style="color:var(--mute)">${fmtT(e.started_at)} · ${dur(e.ended_at - e.started_at)} · ${e.record_count}件${e.fail_count ? ` · 失敗${e.fail_count}回` : ''}${e.end_reason === 'auto_max_duration' ? ' · 自動終了' : ''}</small></span>
      <span>${e.record_count ? `<a href="${eventsApi.recordsUrl(e.id, sid)}" target="_blank" rel="noopener" style="color:var(--ac)">記録(JSON)</a>` : '記録なし'}</span></div>`).join('') : '<div class="ttl">履歴なし</div>';
  }
  const render = () => demo ? renderDemo() : renderLive();
  return { render, show: () => { if (!demo) load(); } };
}
