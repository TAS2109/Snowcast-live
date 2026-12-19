import { ELEMENTS } from '../core/elements.js';
import { $, fmtT, elementChips, markRange, stationOptions } from './common.js';
import { drawChart } from './chart.js';
import { chartOpts } from './panel.js';
import { valueHtml, hasUnit, pointState, seriesNote } from './status.js';
import { byId } from '../config/stations.js';
export function init(ctx) {
  const { store, provider } = ctx, sl = $('#tlSlider'); let pts = [], tok = 0, last = '', note = { empty: null };
  $('#tlStation').innerHTML = stationOptions(ctx.stations);
  $('#tlStation').onchange = e => store.set({ stationId: e.target.value });
  $('#tlChips').onclick = e => { const b = e.target.closest('[data-k]'); if (b) store.set({ element: b.dataset.k }); };
  $('#tlRange').onclick = e => { const b = e.target.closest('[data-h]'); if (b) store.set({ range: +b.dataset.h }); };
  sl.oninput = () => read();
  function read() {
    const E = ELEMENTS[store.get().element], p = pts[+sl.value];
    const k = p && !provider.isDemo ? pointState(p) : null;
    $('#tlRead').innerHTML = p ? `${fmtT(p.t)}<b>${valueHtml(E, p.v, k)}</b>${E.unit && hasUnit(p.v, k) ? E.unit : ''}` : '';
    drawChart($('#tlChart'), pts, chartOpts(E, provider, { cursor: +sl.value, empty: note.empty }));
  }
  async function render() {
    const s = store.get(), E = ELEMENTS[s.element], key = [s.stationId, s.element, s.range].join(), my = ++tok;
    $('#tlStation').value = s.stationId; elementChips($('#tlChips'), s.element); markRange($('#tlRange'), s.range);
    const step = s.range <= 12 ? 10 : 30, r = await provider.getSeries(s.stationId, s.element, s.range, step);
    if (my !== tok) return;
    const atEnd = key !== last || +sl.value >= pts.length - 1, prev = +sl.value; last = key; pts = r; note = seriesNote(pts, E, provider, byId[s.stationId]); $('#tlNote').innerHTML = note.html;
    sl.max = Math.max(0, pts.length - 1); sl.value = atEnd ? pts.length - 1 : Math.min(prev, pts.length - 1); read();
    const every = 60 / step, rows = pts.filter((_, i) => (pts.length - 1 - i) % every === 0).slice(-12).reverse();
    $('#tlTable').innerHTML = `<div class="r h"><span>時刻(JST)</span><span>${E.label}${E.unit ? ' ' + E.unit : ''}</span></div>` +
      rows.map(p => `<div class="r"><span>${fmtT(p.t)}</span><span>${valueHtml(E, p.v, provider.isDemo ? null : pointState(p))}</span></div>`).join('');
  }
  return { render };
}
