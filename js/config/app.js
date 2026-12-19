// アプリ全体の設定。データソースの切替は dataSource か URL の ?source=api で行う。
export const CONFIG = {
  dataSource: 'api',           // 'api'(既定=気象庁アメダス実測) | 'demo'（?source=demo。全画面にDEMO表示）
  apiBase: '/api',             // Cloudflare Pages Functions (functions/api/*)
  // ブラウザ側の自動更新（初期10分。選択肢と保存は data/updater.js）。気象庁の観測更新は10分間隔
  map: { center: [35.95, 139.0], zoom: 8 },
  tiles: { url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', attribution: '地図: 国土地理院' },
  radar: { tileUrl: null }     // 将来: 実レーダータイルURLをここへ（未使用）
};
