// ブラウザ側の自動更新コントローラ（観測データのみ。サーバー側の定期実行ではない）。
// - 完了後に次回をセットする setTimeout 連鎖 + 実行中フラグ → 多重リクエスト・リクエストの重なりを防ぐ
// - 失敗時は run() が例外を投げるだけ。store の obs は触らないので「直前のデータ」がそのまま残る
// - 非表示タブでは取得せず、復帰時に期限切れなら即更新（無料枠・API負荷の節約）
// 状態は store.upd: { phase:'idle'|'loading'|'ok'|'err', paused, intervalMs, lastTryAt, fetchedAt, obsTime, error, nextAt }
//   fetchedAt=最終取得（成功）時刻 / obsTime=その観測時刻（気象庁の観測時刻）。別物として保持する。
const KEY = 'snowcast.refreshMin.v1';
export const INTERVAL_OPTIONS = [5, 10, 15, 30];   // 分
export const DEFAULT_MIN = 10;
const loadMin = () => { try { const v = +localStorage.getItem(KEY); return INTERVAL_OPTIONS.includes(v) ? v : DEFAULT_MIN; } catch { return DEFAULT_MIN; } };

/** @param run 取得を実行し {fetchedAt, obsTime} を返す。失敗時は例外 */
export function createUpdater({ store, run }) {
  let timer = null, inflight = null, waitingVisible = false;
  const upd = p => store.set({ upd: { ...store.get().upd, ...p } });
  const interval = () => store.get().upd.intervalMs;
  const due = () => { const t = store.get().upd.lastTryAt; return t == null || Date.now() - t >= interval(); };
  store.set({ upd: { phase: 'idle', paused: false, intervalMs: loadMin() * 60000, lastTryAt: null, fetchedAt: null, obsTime: null, error: null, nextAt: null } });

  function schedule() {
    clearTimeout(timer); timer = null;
    if (store.get().upd.paused) return upd({ nextAt: null });
    const delay = Math.max(0, (store.get().upd.lastTryAt ?? Date.now()) + interval() - Date.now());
    upd({ nextAt: Date.now() + delay });
    timer = setTimeout(tick, delay);
  }
  function tick() {
    timer = null;
    if (document.hidden) { waitingVisible = true; return upd({ nextAt: null }); }
    refresh();
  }
  function refresh() {
    if (inflight) return inflight;   // 実行中は新しい要求を出さない
    clearTimeout(timer); timer = null; waitingVisible = false;
    upd({ phase: 'loading', lastTryAt: Date.now(), nextAt: null });
    inflight = (async () => {
      try { const r = await run(); upd({ phase: 'ok', fetchedAt: r?.fetchedAt || Date.now(), obsTime: r?.obsTime ?? null, error: null }); }
      catch (e) { upd({ phase: 'err', error: String(e?.message || e) }); }
      finally { inflight = null; schedule(); }
    })();
    return inflight;
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !store.get().upd.paused && !inflight && (waitingVisible || due())) refresh();
  });
  return {
    start: refresh,
    pause() { clearTimeout(timer); timer = null; waitingVisible = false; upd({ paused: true, nextAt: null }); },
    resume() {
      upd({ paused: false });
      if (inflight) return;   // 完了時に schedule される
      if (store.get().upd.phase === 'err' || due()) { if (document.hidden) waitingVisible = true; else refresh(); } else schedule();
    },
    setIntervalMin(min) {
      if (!INTERVAL_OPTIONS.includes(min)) return;
      try { localStorage.setItem(KEY, String(min)); } catch {}
      upd({ intervalMs: min * 60000 });
      if (!inflight && !store.get().upd.paused && !waitingVisible) schedule();
    }
  };
}
