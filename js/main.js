import { STATIONS } from './config/stations.js';
import { createProvider } from './data/provider.js';
import { demoProvider } from './data/demo.js';
import { createStore } from './state.js';
import * as mapUI from './ui/map.js';
import * as panelUI from './ui/panel.js';
import * as timelineUI from './ui/timeline.js';
import * as forecastUI from './ui/forecast.js';
import * as radarUI from './ui/radar.js';
import * as eventUI from './ui/event.js';
import { $, fmtT } from './ui/common.js';
import { liveInfo } from './ui/status.js';
import { createUpdater } from './data/updater.js';
import * as updateUI from './ui/update.js';

const provider = createProvider();
const store = createStore({ view: 'map', stationId: 'tokyo', element: 'temp', panel: 'normal', range: 24, obs: {} });
const ctx = { provider, store, stations: STATIONS };
const badge = $('#srcBadge');
// ヘッダのバッジ: 実際の取得状態に連動（LIVE=実データ取得成功のみ / DELAYED / 取得失敗 / CONNECTING / DEMO DATA）。判定は ui/status.js の liveInfo
const paintBadge = () => { const i = liveInfo(provider, undefined, false); badge.textContent = i.text; badge.className = 'badge ' + i.cls; badge.title = i.title; };
paintBadge();

const map = mapUI.init(ctx), panel = panelUI.init(ctx), timeline = timelineUI.init(ctx),
  event = eventUI.init(ctx),
  // 予測・レーダーは実APIが未実装（501）のため常にデモ供給元を使う（各画面で DEMO 表示。実測の LIVE MAP/TIMELINE とは混在させない）
  forecast = forecastUI.init({ ...ctx, provider: demoProvider }), radar = radarUI.init({ ...ctx, provider: demoProvider });
const views = { map: { render() { map.render(); panel.render(); }, show: () => map.invalidate() }, timeline, forecast, radar, event: { render: event.render, show: event.show } };

function paint() {
  const v = store.get().view;
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('active', x.id === 'v-' + v));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  views[v].show?.(); views[v].render();
  if (v !== 'event') event.render();
}
$('#nav').onclick = e => { const b = e.target.closest('[data-view]'); if (b) store.set({ view: b.dataset.view }); };
let lastView = null;
// 自動更新で変わるのは obs / obsErr / upd のみ: 地図マーカー・観測値・更新状態だけ再描画（時系列・予測・レーダーは再取得しない）
let updUI = null;   // createUpdater が生成時に store.set するため、先に宣言しておく
const DATA_KEYS = ['obs', 'obsErr', 'upd'];
store.subscribe((s, keys) => {
  if (s.view !== lastView) { lastView = s.view; paint(); updUI?.render(); return; }
  if (keys.every(k => DATA_KEYS.includes(k))) {
    if (keys.includes('upd')) updUI?.render();
    if (keys.some(k => k !== 'upd')) { if (s.view === 'map') { map.render(); panel.render({ light: true }); } else if (s.view === 'event') event.show(); }
    return;
  }
  views[s.view].render();
});

// 取得処理。失敗時は obs を更新しない（直前のデータを保持）。多重実行防止・間隔・一時停止は data/updater.js
async function fetchObs() {
  try {
    const obs = await provider.getObservations(STATIONS.map(s => s.id));
    store.set({ obs });
    return { fetchedAt: provider.getMeta?.()?.fetchedAt, obsTime: Object.values(obs).reduce((a, o) => Math.max(a, o.time || 0), 0) || null };
  } catch (e) { console.error('観測データ取得失敗', e); store.set({ obsErr: Date.now() }); throw e; }   // 失敗を画面（パネル・地図）にも反映するため再描画
  finally { paintBadge(); }
}
const updater = createUpdater({ store, run: fetchObs }); updUI = updateUI.init({ store, updater, isDemo: provider.isDemo });
setInterval(() => { $('#clock').textContent = fmtT(Date.now()) + ' JST'; }, 1000);
$('#clock').textContent = fmtT(Date.now()) + ' JST';
addEventListener('resize', () => views[store.get().view].render());
lastView = 'map'; paint(); updUI.render(); updater.start(); event.show();   // イベント進行中の表示（ナビの点灯）用に初回だけ状態取得
