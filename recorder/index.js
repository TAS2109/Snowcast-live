// 降雪イベント記録用 Cron Worker（Pages Functions には Cron が無いため別Workerで定期実行）。
// 記録処理の本体は functions/_lib/recorder.js（Pages側APIと共有）。
import { tick } from '../functions/_lib/recorder.js';
export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(tick(env.DB, { target: env.RECORD_TARGET || 'all' }).then(r => console.log(JSON.stringify(r)))); }
};
