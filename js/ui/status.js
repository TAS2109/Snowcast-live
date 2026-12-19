// 観測データの「状態」を人に伝えるための表示ヘルパー（UI専用。データ・API仕様は変更しない）。
// 状態は API が返す値そのもの: ok / suspect / missing / not_observed / not_provided / calm / fetch_error（+ 観測APIのみ unavailable）。
// 値を持たない状態を 0 や空欄（--）に見せない。推定・補間はしない。
import { formatValue, valueColor } from '../core/elements.js';

export const STATE = {
  ok:           { label: '正常',       short: '正常',   color: '#4dd0e1' },
  suspect:      { label: '品質疑い',   short: '疑い',   color: '#ffd54f' },
  missing:      { label: '欠測',       short: '欠測',   color: '#9aa5ab' },
  not_observed: { label: '観測対象外', short: '対象外', color: '#69747b' },
  not_provided: { label: '配信対象外', short: '配信外', color: '#69747b' },
  calm:         { label: '静穏',       short: '静穏',   color: '#7fb4c4' },
  fetch_error:  { label: '取得失敗',   short: '取得失敗', color: '#ff5252' },
  unavailable:  { label: '地点データなし', short: '地点なし', color: '#9aa5ab' }
};
const TYPE = { 四: '四要素観測所', 雨: '雨量観測所', 官: '気象官署等' };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 時系列の1点の状態（デモは s を持たない: 値ありなら ok 扱い。デモ判定は別途 isDemo で行う） */
export const pointState = p => p.s || (p.v == null ? 'missing' : 'ok');

/** 観測パネル/地図用: 1要素の状態。null=状態情報なし（デモ・取得前）。 */
export function elState(provider, o, key) {
  if (provider.isDemo) return null;
  if (!o) { const m = provider.getMeta?.(); return !m ? null : m.live === false ? 'fetch_error' : 'unavailable'; }
  return o.elements?.[key] ?? null;
}

/** 値セルのHTML。ok以外は値を出さず状態名を出す（suspect のみ値を警告色で併記）。 */
export function valueHtml(E, v, state) {
  if (state === 'suspect' && v != null)
    return `<span class="sus" title="品質に疑いのある値（正常値ではありません）">${formatValue(E.key, v)}</span><em class="sus-tag">疑</em>`;
  if (state && state !== 'ok') return `<span class="st" style="color:${STATE[state].color}" title="${STATE[state].label}">${STATE[state].short}</span>`;
  return `<span style="color:${valueColor(E.key, v)}">${formatValue(E.key, v)}</span>`;
}
export const hasUnit = (v, state) => v != null && (!state || state === 'ok' || state === 'suspect');

/** 地図マーカー用の短い表示（スペースが狭いので1文字） */
export function markHtml(E, v, state) {
  if (state === 'suspect' && v != null) return `<b class="sus">${formatValue(E.key, v)}?</b>`;
  if (state && state !== 'ok') { const m = { missing: '欠', not_observed: '–', not_provided: '–', calm: '静', fetch_error: '×', unavailable: '–' }[state];
    return `<b class="st" style="color:${STATE[state].color}" title="${STATE[state].label}">${m}</b>`; }
  return `<b style="color:${valueColor(E.key, v)}">${formatValue(E.key, v)}</b>`;
}

/**
 * LIVE表示（ヘッダ/観測パネル共通）。LIVE は「実データ取得に成功し、その地点に値がある」場合のみ。
 * @param scoped true=地点単位（観測パネル）, false=全体（ヘッダ）
 */
export function liveInfo(provider, o, scoped = true) {
  if (provider.isDemo) return { text: scoped ? 'DEMO' : 'DEMO DATA', cls: 'demo', title: 'デモデータ（実測値ではありません）' };
  const m = provider.getMeta?.();
  if (!m) return { text: 'CONNECTING', cls: 'demo', title: '実データ取得待ち' };
  if (!m.live) return { text: '取得失敗', cls: 'err', title: (m.errors || []).join(' / ') || '気象庁データを取得できませんでした' };
  if (scoped && (!o || o.status === 'no_data')) return { text: 'NO DATA', cls: 'demo', title: 'この地点の観測値は配信データにありません' };
  if (m.stale) return { text: 'DELAYED', cls: 'demo', title: `気象庁の最新観測が ${m.ageMin} 分前です` };
  return { text: 'LIVE', cls: 'live', title: scoped && o.status === 'partial' ? '一部の項目に欠測・対象外があります' : '気象庁アメダス実測値' };
}
export const liveTag = (provider, o, scoped = true) => { const i = liveInfo(provider, o, scoped); return `<span class="badge ${i.cls}" title="${esc(i.title)}">${i.text}</span>`; };

/**
 * 時系列の状態説明。
 * @returns {{empty:{title:string,sub?:string,color?:string}, html:string}}
 *   empty=グラフに実測値が無いときにキャンバスへ出す理由 / html=グラフ下の説明行
 */
export function seriesNote(pts, E, provider, st) {
  if (provider.isDemo) return { empty: { title: 'データなし' }, html: '' };
  const total = pts.length, c = {};
  pts.forEach(p => { const s = pointState(p); c[s] = (c[s] || 0) + 1; });
  const usable = (c.ok || 0) + (c.suspect || 0), err = pts.meta?.errors?.[0];
  const tag = k => `<b style="color:${STATE[k].color}">■ ${STATE[k].label}</b>`;
  if (!usable) {
    let k = 'fetch_error';
    if (total) { k = Object.keys(c).sort((a, b) => c[b] - c[a])[0]; if (c.fetch_error && c.fetch_error >= (c.missing || 0)) k = 'fetch_error'; }
    const T = {
      fetch_error: ['取得失敗', '気象庁データを取得できません', `気象庁の時系列データを取得できませんでした${err ? `（${esc(err)}）` : ''}。観測値が無いのではなく、取得できていない状態です。`],
      missing: ['欠測', 'この期間の観測値なし', `${E.label}の観測値が得られていません（欠測、または気象庁が未公開の期間）。値は 0 ではありません。`],
      not_observed: ['観測対象外', `${st?.name ?? ''}では観測していません`, `${st?.name ?? 'この地点'}（${TYPE[st?.type] ?? '観測所'}）では${E.label}を観測していません。`],
      not_provided: ['配信対象外', '気象庁が配信していない項目', `${E.label}は気象庁のアメダス配信に含まれないため実測値がありません（推定値は表示しません）。`],
      calm: ['静穏', '風が弱く風向なし', '静穏のため風向がありません。'],
      suspect: ['品質疑い', '値は参考表示', '']
    }[k] || ['データなし', '', ''];
    return { empty: { title: T[0], sub: T[1], color: STATE[k]?.color }, html: `${tag(k in STATE ? k : 'missing')} ${T[2]}` };
  }
  const parts = [`<span>実測 ${c.ok || 0}/${total}点</span>`];
  for (const k of ['suspect', 'missing', 'fetch_error', 'calm', 'not_observed']) if (c[k]) parts.push(`<span style="color:${STATE[k].color}">${STATE[k].label} ${c[k]}</span>`);
  let extra = '';
  if (c.suspect) extra += ' 品質疑いの値は線に含めず ○ で表示します。';
  if (c.fetch_error) extra += ' 取得失敗の区間は欠測ではなく未取得です。';
  return { empty: null, html: parts.join(' · ') + (extra ? `<div class="sub">${extra.trim()}</div>` : '') };
}
