import { CONFIG } from '../config/app.js';
import { PHASE } from '../core/elements.js';
import { $, fmtT, demoTag } from './common.js';
const INT = [[1, '#2a6f7a', '<1'], [5, '#4dd0e1', '1-5'], [15, '#ffd54f', '5-15'], [Infinity, '#ff5252', '15+']];
const icol = v => INT.find(x => v < x[0])[1];
export function init(ctx) {
  const { provider } = ctx; let map, grp, data = null, layer = 'cloud', loading = false;
  const sl = $('#rdSlider');
  function draw() {
    if (!data) return; const f = data.frames[+sl.value]; grp.clearLayers();
    f.cells.forEach(c => { const col = layer === 'cloud' ? icol(c.mmh) : PHASE[c.phase][1];
      L.circle([c.lat, c.lon], { radius: c.radiusKm * 1000, stroke: false, fillColor: col, fillOpacity: .38 }).addTo(grp);
      L.circle([c.lat, c.lon], { radius: c.radiusKm * 500, stroke: false, fillColor: col, fillOpacity: .35 }).addTo(grp); });
    $('#rdRead').textContent = `${fmtT(f.time)} JST${data.isDemo ? ' · DEMO DATA（実際のレーダーではありません）' : ''}`;
    $('#rdLegend').innerHTML = layer === 'cloud' ? INT.map(x => `<span><i class="dot" style="background:${x[1]}"></i>${x[2]}mm/h</span>`).join('')
      : [1, 2, 3].map(k => `<span><i class="dot" style="background:${PHASE[k][1]}"></i>${PHASE[k][0]}</span>`).join('');
  }
  $('#rdLayer').onclick = e => { const b = e.target.closest('[data-l]'); if (!b) return; layer = b.dataset.l; [...$('#rdLayer').children].forEach(x => x.classList.toggle('on', x === b)); draw(); };
  sl.oninput = draw;
  async function render() {
    if (!map) { map = L.map('radarMap', { zoomControl: false, zoomSnap: .5 }).setView(CONFIG.map.center, CONFIG.map.zoom);
      L.tileLayer(CONFIG.tiles.url, { className: 'tiles-dark', attribution: CONFIG.tiles.attribution, maxZoom: 14 }).addTo(map); grp = L.layerGroup().addTo(map); }
    setTimeout(() => map.invalidateSize(), 0);
    if (data || loading) return; loading = true;
    data = await provider.getRadar(); loading = false;
    $('#rdBadge').innerHTML = demoTag(data.isDemo); sl.max = data.frames.length - 1; sl.value = sl.max; draw();
  }
  return { render };
}
