import { MONITORED } from '../config/stations.js';
import { $, fmtT, stationOptions, toLocalInput, demoTag } from './common.js';
import { userForecasts } from '../data/storage.js';
const SRC = [['jma', '気象庁予測'], ['ai', 'AI予測'], ['user', '独自予測']];
export function init(ctx) {
  const { store, provider } = ctx; let last = '', force = 0;
  $('#fcStation').innerHTML = stationOptions(ctx.stations);
  $('#fcStation').onchange = e => store.set({ stationId: e.target.value });
  $('#ufSave').onclick = () => { const id = store.get().stationId, v = $('#ufSnow').value, o = $('#ufOnset').value;
    if (v === '') return; userForecasts.set(id, { stationId: id, source: 'user', isDemo: false, snowCm: +v, onset: o ? new Date(o).getTime() : null, issuedAt: Date.now(), note: $('#ufNote').value }); force++; render(); };
  $('#ufClear').onclick = () => { userForecasts.clear(store.get().stationId); force++; render(); };
  const card = (name, f) => `<div class="card"><div class="ttl">${name}</div>${f ? `<div class="big">${f.snowCm}<small style="display:inline"> cm</small></div><small>開始 ${f.onset ? fmtT(f.onset) : '--'}</small><small>発表 ${fmtT(f.issuedAt)}</small>${f.note ? `<small>${f.note.replace(/</g, '&lt;')}</small>` : ''}${demoTag(f.isDemo)}` : '<small>未入力</small>'}</div>`;
  async function render() {
    const s = store.get(), key = s.stationId + '|' + force; if (key === last) return; last = key;
    $('#fcStation').value = s.stationId;
    const fc = await provider.getForecasts(s.stationId), u = userForecasts.get(s.stationId), all = { ...fc, user: u };
    $('#fcCards').innerHTML = SRC.map(([k, n]) => card(n, all[k])).join('');
    const mx = Math.max(1, ...SRC.map(([k]) => all[k]?.snowCm || 0));
    $('#fcBars').innerHTML = SRC.map(([k, n]) => `<div class="bar ${k}"><i>${n}</i><div style="width:${(all[k]?.snowCm || 0) / mx * 60}%"></div><span>${all[k] ? all[k].snowCm + 'cm' : '--'}</span></div>`).join('');
    $('#ufSnow').value = u ? u.snowCm : ''; $('#ufOnset').value = u?.onset ? toLocalInput(u.onset) : ''; $('#ufNote').value = u?.note || '';
    const rows = await Promise.all(MONITORED.map(async st => ({ st, f: await provider.getForecasts(st.id), u: userForecasts.get(st.id) })));
    $('#fcTable').innerHTML = '<div class="r h"><span>地点</span><span>気象庁</span><span>AI</span><span>独自</span></div>' +
      rows.map(({ st, f, u }) => `<div class="r"><span>${st.name}</span><span>${f.jma.snowCm}</span><span>${f.ai.snowCm}</span><span>${u ? u.snowCm : '-'}</span></div>`).join('') +
      (provider.isDemo ? '<div class="ttl" style="margin-top:6px">気象庁・AIはデモ値（cm）</div>' : '');
  }
  return { render };
}
