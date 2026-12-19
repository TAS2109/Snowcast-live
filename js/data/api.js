// 実API用プロバイダ。demoProvider と同じインターフェースで Pages Functions (/api/*) を呼ぶ。
// getObservations は /api/observations（気象庁アメダス実況）を呼び、{ [観測所番号]: Observation } を返す。
// Observation = { stationId, time, source:'amedas', status, values, elements, qc, extra }（elements=項目ごとの状態）
// getSeries は /api/series（地点別10分値）を呼び、[{t, v|null, s}] を時刻昇順・等間隔で返す（v:null=欠測、s=状態）。失敗時も例外を投げず []（UIは「データなし」表示）。
// LIVE判定は getMeta().live / getSeriesMeta().live（実データ取得に成功した場合のみ true）。forecasts/radar は未実装（501）。
import { CONFIG } from '../config/app.js';
const get = async p => { const r = await fetch(CONFIG.apiBase + p); if (!r.ok) throw new Error(`API ${r.status}`); return r.json(); };
let meta = null, seriesMeta = null;
export const apiProvider = {
  id: 'api', label: '実データ', isDemo: false,
  getMeta: () => meta,
  getSeriesMeta: () => seriesMeta,
  async getObservations(ids) {
    try {
      const r = await fetch(`${CONFIG.apiBase}/observations?ids=${ids.join(',')}`);
      const j = await r.json().catch(() => null);
      meta = j?.meta ?? { live: false, errors: [`API ${r.status}`] };
      if (!r.ok || !j?.observations) throw new Error(`API ${r.status}`);
      return j.observations;
    } catch (e) { meta = meta?.live === false ? meta : { live: false, errors: [String(e.message || e)] }; throw e; }
  },
  async getSeries(id, key, hours, stepMin) {
    try {
      const r = await fetch(`${CONFIG.apiBase}/series?id=${id}&el=${key}&hours=${hours}&step=${stepMin}`);
      const j = await r.json().catch(() => null);
      seriesMeta = j?.meta ?? { live: false, errors: [j?.error || `API ${r.status}`] };
      const pts = r.ok && Array.isArray(j?.points) ? j.points : [];
      pts.meta = seriesMeta;   // この応答のメタを配列に添付（UIが理由表示に使う。並行リクエストでも取り違えない）
      return pts;
    } catch (e) { seriesMeta = { live: false, errors: [String(e.message || e)] }; const pts = []; pts.meta = seriesMeta; return pts; }
  },
  getForecasts: id => get(`/forecasts?id=${id}`),
  getRadar: () => get('/radar')
};
