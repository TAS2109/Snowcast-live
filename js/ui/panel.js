import { ELEMENTS } from '../core/elements.js';
import { byId } from '../config/stations.js';
import { $, fmtT, markRange } from './common.js';
import { drawChart } from './chart.js';
import { elState, valueHtml, hasUnit, liveTag, seriesNote, STATE } from './status.js';
export const chartOpts = (E, provider, extra = {}) => ({ color: '#4dd0e1', bars: E.bars, step: E.step, zero: E.zero, demo: provider.isDemo,
  ...(E.key === 'phase' ? { ticks: [0, 1, 2, 3], yfmt: v => ['—', '雨', 'みぞれ', '雪'][v] } : {}), ...extra });
export function init(ctx) {
  const { store, provider } = ctx, P = $('#panel'); let tok = 0;
  $('#pHandle').onclick = () => store.set({ panel: store.get().panel === 'min' ? 'normal' : 'min' });
  $('#pMode').onclick = () => store.set({ panel: store.get().panel === 'detail' ? 'normal' : 'detail' });
  $('#pGrid').onclick = e => { const b = e.target.closest('[data-k]'); if (b) store.set({ element: b.dataset.k }); };
  $('#pRange').onclick = e => { const b = e.target.closest('[data-h]'); if (b) store.set({ range: +b.dataset.h }); };
  async function render(opt) {   // opt.light=観測値の自動更新時: 値セルのみ更新し時系列は再取得しない
    const s = store.get(), st = byId[s.stationId], o = s.obs[st.id];
    P.dataset.mode = s.panel; $('#pMode').textContent = s.panel === 'detail' ? '通常' : '詳細';
    $('#pName').textContent = st.name;
    $('#pMeta').textContent = `${st.pref} · 標高${st.elev}m · ${o ? fmtT(o.time) + ' 観測' : '--'}`;
    $('#pBadge').innerHTML = liveTag(provider, o);   // 実際の取得状態と連動（LIVE/DELAYED/NO DATA/取得失敗/DEMO）
    $('#pGrid').innerHTML = Object.values(ELEMENTS).map(E => { const v = o ? o.values[E.key] : null, k = elState(provider, o, E.key);
      return `<button class="cell${E.key === s.element ? ' on' : ''}${k && k !== 'ok' ? ' s-' + k : ''}" data-k="${E.key}" title="${k ? STATE[k].label : ''}"><span class="l">${E.label}</span><span class="v">${valueHtml(E, v, k)}</span>${E.unit && hasUnit(v, k) ? `<small>${E.unit}</small>` : ''}</button>`; }).join('');
    if (s.panel !== 'detail' || opt?.light) return;
    markRange($('#pRange'), s.range);
    const E = ELEMENTS[s.element], my = ++tok;
    $('#pChartTitle').textContent = `${E.label}${E.unit ? ' [' + E.unit + ']' : ''} 過去${s.range}時間`;
    const pts = await provider.getSeries(st.id, E.key, s.range, s.range <= 12 ? 10 : 30);
    if (my !== tok) return;
    const note = seriesNote(pts, E, provider, st); $('#pChartNote').innerHTML = note.html;
    drawChart($('#pChart'), pts, chartOpts(E, provider, { empty: note.empty }));
  }
  return { render };
}
