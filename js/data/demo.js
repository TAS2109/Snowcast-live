// デモデータ提供元。全データ source:'demo' / isDemo:true。実測値ではない。
import { byId } from '../config/stations.js';
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const noise = key => { let a = hash(key); a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const H = 3600000, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const stormAt = t => { const sp = ((t / H) % 48) / 48; return { sp, storm: Math.exp(-(((sp - 0.5) / 0.12) ** 2)) }; };

function sample(st, t) {
  t = Math.floor(t / 600000) * 600000;
  const r = k => noise(st.id + k + t), { sp, storm } = stormAt(t);
  const day = (((t / H) + 9) % 24) / 24, kst = 0.6 + noise(st.id) * 0.8;
  const temp = 4 - 6.5 * st.elev / 1000 - (st.lat - 35.5) * 1.2 + 3 * Math.sin(2 * Math.PI * (day - 0.375)) - 4 * storm + (r('t') - .5) * .4;
  const precip = storm > 0.12 ? storm * (0.8 + 3 * r('p')) * kst : 0;
  const A = (st.elev / 60 + Math.max(0, st.lat - 35.3) * 4) * 1.5;
  const sc = 1 / (1 + Math.exp(-(sp - 0.5) / 0.05)), decay = sp > 0.62 ? Math.max(0, 1 - (sp - 0.62) / 0.3) : 1;
  const snow = Math.round(A * sc * decay * kst);
  const rh = clamp(55 + 35 * storm + (r('h') - .5) * 10, 20, 100);
  const g = Math.log(rh / 100) + 17.62 * temp / (243.12 + temp);
  const dew = 243.12 * g / (17.62 - g);
  const wet = temp - (100 - rh) * 0.05;
  const phase = precip < 0.1 ? 0 : wet <= 0.5 ? 3 : wet <= 1.5 ? 2 : 1;
  const f = (v, d = 1) => +v.toFixed(d);
  return { temp: f(temp), precip: f(precip), snow, humidity: Math.round(rh),
    windDir: Math.round((330 + 60 * storm + (r('d') - .5) * 30 + 360) % 360),
    windSpeed: f(Math.max(0, 2 + 5 * storm + (r('w') - .5) * 3)),
    pressure: f(1015 - 0.12 * st.elev - 14 * storm + 2 * Math.sin(2 * Math.PI * t / H / 24)), dewpoint: f(dew), phase };
}

export const demoProvider = {
  id: 'demo', label: 'デモデータ', isDemo: true,
  async getObservations(ids, at = Date.now()) {
    const out = {}; for (const id of ids) out[id] = { stationId: id, time: Math.floor(at / 600000) * 600000, source: 'demo', values: sample(byId[id], at) };
    return out;
  },
  async getSeries(id, key, hours = 24, stepMin = 10) {
    const st = byId[id], end = Math.floor(Date.now() / 600000) * 600000, pts = [];
    for (let t = end - hours * H; t <= end; t += stepMin * 60000) pts.push({ t, v: sample(st, t)[key] });
    return pts;
  },
  async getForecasts(id) {
    const st = byId[id], now = Date.now(), cs = Math.floor(now / H / 48) * 48 * H;
    let onset = cs + 0.38 * 48 * H; if (onset < now) onset += 48 * H; const base = onset - 0.38 * 48 * H;
    const truth = sample(st, base + 0.6 * 48 * H).snow, issued = Math.floor(now / (6 * H)) * 6 * H;
    const mk = (k, e, oe) => ({ stationId: id, source: k, isDemo: true, issuedAt: issued,
      snowCm: Math.max(0, Math.round(truth * (1 + (noise(id + k) - .5) * e))), onset: onset + Math.round((noise(id + k + 'o') - .5) * oe) * H });
    return { jma: mk('jma', .3, 4), ai: mk('ai', .5, 6) };
  },
  async getRadar() {
    const now = Math.floor(Date.now() / 600000) * 600000, frames = [];
    const seeds = Array.from({ length: 7 }, (_, i) => ({ lat: 35.2 + noise('rl' + i) * 1.3, lon: 138.2 + noise('ro' + i) * 2.2, r: 14 + noise('rr' + i) * 26, mm: 1 + noise('rm' + i) * 22 }));
    for (let i = 0; i <= 12; i++) {
      const t = now - (12 - i) * 600000, d = i - 12;
      frames.push({ time: t, cells: seeds.map(s => { const lat = s.lat + d * 0.045, lon = s.lon + d * 0.055;
        return { lat, lon, radiusKm: s.r, mmh: s.mm, phase: lat > 36 || lon < 138.9 ? 3 : lat > 35.6 ? 2 : 1 }; }) });
    }
    return { isDemo: true, frames };
  }
};
