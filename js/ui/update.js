// 自動更新の状態表示と操作（更新中/成功/失敗・間隔・一時停止）。DOMは初回のみ組み立て、以降は文字だけ更新（開いた選択肢を閉じない）。
import { INTERVAL_OPTIONS } from '../data/updater.js';
import { $, hm } from './common.js';

export function init({ store, updater, isDemo }) {
  const sel = $('#updInt'), btn = $('#updPause'), st = $('#updState'), nx = $('#updNext');
  sel.innerHTML = INTERVAL_OPTIONS.map(m => `<option value="${m}">${m}分</option>`).join('');
  sel.onchange = () => updater.setIntervalMin(+sel.value);
  btn.onclick = () => store.get().upd.paused ? updater.resume() : updater.pause();
  function render() {
    const u = store.get().upd; if (!u) return;
    const P = u.paused ? '一時停止中 · ' : '';
    let text = '待機中', cls = '';
    if (u.phase === 'loading') { text = '更新中…'; cls = 'w'; }
    else if (u.phase === 'ok') text = isDemo ? 'デモ更新' : `更新成功 ${u.lastTryAt ? hm(u.lastTryAt) : ''}`;
    else if (u.phase === 'err') { text = `更新失敗 ${hm(u.lastTryAt)} · 前回のデータを表示中`; cls = 'e'; }
    st.textContent = P + text; st.className = cls; st.title = u.error || '';
    nx.textContent = u.nextAt ? `次回 ${hm(u.nextAt)}` : '';
    sel.value = String(u.intervalMs / 60000);
    btn.textContent = u.paused ? '再開' : '一時停止';
    btn.setAttribute('aria-pressed', u.paused ? 'true' : 'false');
  }
  return { render };
}
