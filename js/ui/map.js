// LIVE MAP。全アメダス地点に、選択中の観測項目の「実測値」を直接表示する。
// 値・状態は store.obs（provider 経由の観測API）のみから取得。値の無い地点は 0 にせず状態（欠/–/静/×/?）で区別する。
import { CONFIG } from '../config/app.js';
import { ELEMENTS, valueColor } from '../core/elements.js';
import { byId } from '../config/stations.js';
import { elState, markHtml, STATE } from './status.js';
import { $, fmtT, hm } from './common.js';

const STALE_MIN = 30;
export function init(ctx) {
  const { store, stations, provider } = ctx;
  const m = L.map('map', { zoomControl: false, attributionControl: true, zoomSnap: .5 }).setView(CONFIG.map.center, CONFIG.map.zoom);
  L.tileLayer(CONFIG.tiles.url, { className: 'tiles-dark', attribution: CONFIG.tiles.attribution, maxZoom: 14 }).addTo(m);
  const mk = {};

  // タップした地点が、下から開く観測パネルや上部の操作帯に隠れないよう、見える範囲へ寄せる
  function reveal(st) {
    requestAnimationFrame(() => {
      const top = ($('#v-map .overlay.top')?.offsetHeight || 0) + 16, room = m.getSize().y - ($('#panel')?.offsetHeight || 0) - 36;
      const y = m.latLngToContainerPoint([st.lat, st.lon]).y;
      if (room > top && (y > room || y < top)) m.panBy([0, y - (top + room) / 2]);
    });
  }
  stations.forEach(st => {
    mk[st.id] = L.marker([st.lat, st.lon], { keyboard: false }).addTo(m).on('click', () => {
      const s = store.get(); store.set({ stationId: st.id, panel: s.panel === 'min' ? 'normal' : s.panel }); reveal(st); });
  });
  // ズーム段階でマーカーの密度を調整（低倍率=小さく / 高倍率=全地点名も表示）
  const box = m.getContainer(), zc = () => { const z = m.getZoom(); box.classList.toggle('z-lo', z < 9); box.classList.toggle('z-hi', z >= 10); };
  m.on('zoomend', zc); zc();

  $('#elChips').onclick = e => { const b = e.target.closest('[data-k]'); if (b) store.set({ element: b.dataset.k }); };
  $('#mapFit').onclick = () => m.fitBounds(L.latLngBounds(stations.map(s => [s.lat, s.lon])), { padding: [24, 24] });   // 島しょ部を含む全地点
  $('#mapLegendBtn').onclick = () => { const l = $('#mapLegend'); l.hidden = !l.hidden; };
  $('#mapLegend').innerHTML = [
    '<span><b>12.3</b> 実測値（色は値に応じて変化）</span>', `<span style="color:${STATE.suspect.color}"><b>12.3?</b> 品質疑い（参考値）</span>`,
    `<span style="color:${STATE.missing.color}"><b>欠</b> 欠測</span>`, `<span style="color:${STATE.not_observed.color}"><b>–</b> 観測対象外 / 配信対象外 / 地点データなし</span>`,
    `<span style="color:${STATE.calm.color}"><b>静</b> 静穏</span>`, `<span style="color:${STATE.fetch_error.color}"><b>×</b> 取得失敗</span>`,
    '<span><b>◆名前</b> 重点監視12地点</span>'].join('');

  // 項目チップ: 全地点が「配信対象外」の項目（露点・雨雪判別）は実データでは選べない。値のある地点が0の項目は薄く表示
  function chips(s, stat) {
    const live = !provider.isDemo && Object.keys(s.obs).length > 0;
    $('#elChips').innerHTML = Object.values(ELEMENTS).filter(E => !live || E.key === s.element || !stat[E.key].np || stat[E.key].np + stat[E.key].na < stations.length)
      .map(E => `<button data-k="${E.key}" class="${E.key === s.element ? 'on' : ''}${live && !stat[E.key].ok && !stat[E.key].sus ? ' off' : ''}">${E.label}</button>`).join('');
  }
  function obsLines(s, E, counts) {
    if (provider.isDemo) return ['<span class="w">DEMO DATA · 実測値ではありません</span>', ''];
    const meta = provider.getMeta?.(), os = Object.values(s.obs);
    if (!meta && !os.length) return ['実データ取得中…', ''];
    const t = os.reduce((a, o) => Math.max(a, o.time || 0), 0), age = t ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null;
    const failed = meta && !meta.live;
    const l1 = failed ? `<span class="e">取得失敗</span> ${t ? `最後の観測 ${fmtT(t)} JST` : '観測値なし'}`
      : `観測 ${t ? fmtT(t) : '--'} JST${age != null ? `<span class="${age > STALE_MIN ? 'w' : ''}">（${age}分前）</span>` : ''}`;
    const parts = [`${E.label} 実測 ${counts.ok || 0}/${stations.length}`];
    for (const k of ['suspect', 'missing', 'calm', 'not_observed', 'not_provided', 'unavailable', 'fetch_error']) if (counts[k]) parts.push(`<span style="color:${STATE[k].color}">${STATE[k].label} ${counts[k]}</span>`);
    return [l1, `${s.upd?.fetchedAt ? `${failed ? '最終取得(成功)' : '取得'} ${hm(s.upd.fetchedAt)} · ` : ''}${parts.join(' · ')}`];
  }

  function render() {
    const s = store.get(), E = ELEMENTS[s.element], selId = byId[s.stationId]?.id, counts = {}, stat = {};
    Object.keys(ELEMENTS).forEach(k => { stat[k] = { ok: 0, sus: 0, np: 0, na: 0 }; });
    stations.forEach(st => {   // 項目チップ用: 項目ごとの地点状態
      const o = s.obs[st.id]; for (const k of Object.keys(ELEMENTS)) { const e = elState(provider, o, k);
        if (e === 'ok' || e === 'calm') stat[k].ok++; else if (e === 'suspect') stat[k].sus++; else if (e === 'not_provided') stat[k].np++; else if (e === 'unavailable') stat[k].na++; }
    });
    chips(s, stat);
    $('#mapUnit').textContent = `${E.label}${E.unit ? ' [' + E.unit + ']' : ''}${provider.isDemo ? ' · DEMO' : ''}`;
    stations.forEach(st => {
      const o = s.obs[st.id], v = o ? o.values[s.element] : null, k = elState(provider, o, s.element), sel = st.id === selId;
      counts[k || (v != null ? 'ok' : 'none')] = (counts[k || (v != null ? 'ok' : 'none')] || 0) + 1;
      const col = !k || k === 'ok' ? valueColor(s.element, v) : STATE[k].color;   // 値の色帯（値に応じて変化）。値なしは状態色
      mk[st.id].setIcon(L.divIcon({ className: 'mkw', iconSize: [0, 0], html:
        `<div class="mk${st.monitored ? ' mon' : ''}${sel ? ' sel' : ''}" title="${st.name}"><u style="background:${col}"></u><i>${st.monitored ? '◆' : ''}${st.name}</i>${markHtml(E, v, k)}</div>` }));
      // 重なった時は 選択 > 重点監視 > 実測値あり > 状態表示 の順に前面
      mk[st.id].setZIndexOffset(sel ? 1000 : st.monitored ? 200 : (!k || k === 'ok') ? 100 : 0);
    });
    const [l1, l2] = obsLines(s, E, counts);
    $('#mapObs').innerHTML = `<div>${l1}</div>${l2 ? `<div>${l2}</div>` : ''}`;
  }
  return { render, invalidate: () => m.invalidateSize() };
}
