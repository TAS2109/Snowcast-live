// 観測項目の定義（型・単位・表示色）。観測データ構造:
// Observation = { stationId, time(ms), source:'demo'|'amedas', values:{temp,precip,snow,humidity,windDir,windSpeed,pressure,dewpoint,phase} }
// phase: 0=なし 1=雨 2=みぞれ 3=雪
const th = (a, d) => v => { for (const [l, c] of a) if (v < l) return c; return d; };
const DIR = ['北','北北東','北東','東北東','東','東南東','南東','南南東','南','南南西','南西','西南西','西','西北西','北西','北北西'];
export const dirName = d => DIR[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
export const PHASE = { 0: ['—', '#6b757b'], 1: ['雨', '#4fc3f7'], 2: ['みぞれ', '#b39ddb'], 3: ['雪', '#ffffff'] };
const tcol = th([[-3, '#4dd0e1'], [0, '#b5ecff'], [3, '#eceff1'], [8, '#cfd8dc']], '#ffcc80');
export const ELEMENTS = {
  temp:     { key: 'temp', label: '気温', unit: '℃', d: 1, color: tcol },
  precip:   { key: 'precip', label: '降水量', unit: 'mm/h', d: 1, bars: true, zero: true, color: th([[0.05, '#6b757b'], [1, '#2fa3b3'], [5, '#4dd0e1'], [15, '#ffd54f']], '#ff5252') },
  snow:     { key: 'snow', label: '積雪深', unit: 'cm', d: 0, zero: true, color: th([[0.5, '#6b757b'], [10, '#b5ecff'], [30, '#4dd0e1'], [60, '#ffd54f']], '#ff5252') },
  humidity: { key: 'humidity', label: '湿度', unit: '%', d: 0, color: th([[40, '#8a949a'], [70, '#cfd8dc'], [90, '#9fe8f0']], '#4dd0e1') },
  windDir:  { key: 'windDir', label: '風向', unit: '', d: 0, color: () => '#cfd8dc' },
  windSpeed:{ key: 'windSpeed', label: '風速', unit: 'm/s', d: 1, zero: true, color: th([[3, '#8a949a'], [8, '#cfd8dc'], [14, '#ffd54f']], '#ff5252') },
  pressure: { key: 'pressure', label: '気圧', unit: 'hPa', d: 0, color: th([[1000, '#ffd54f'], [1010, '#cfd8dc']], '#b5ecff') },
  dewpoint: { key: 'dewpoint', label: '露点温度', unit: '℃', d: 1, color: tcol },
  phase:    { key: 'phase', label: '雨雪判別', unit: '', d: 0, step: true, color: v => PHASE[v][1] }
};
export const formatValue = (k, v) => v == null ? '--' : k === 'phase' ? PHASE[v][0] : k === 'windDir' ? dirName(v) : (+v).toFixed(ELEMENTS[k].d);
export const valueColor = (k, v) => v == null ? '#6b757b' : ELEMENTS[k].color(v);
