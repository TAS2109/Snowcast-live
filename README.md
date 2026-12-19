# SNOWCAST LIVE（基盤）
ビルド不要の静的構成（ES Modules + Leaflet）。既存Snowcastとは独立。

## 起動 / 公開
- ローカル: `npx serve .` または `python3 -m http.server`（file://では動作しません）
- Cloudflare Pages: Framework=None、Build command=空、Output directory=`/`

## 構成
- `js/config/stations.js` 地点の一元管理（配列に追加すれば全画面へ反映）
- `js/core/elements.js` 観測項目の型・単位・色
- `js/data/` provider（`demo.js` / `api.js`）。同じインターフェースなので差替え可。`?source=demo` でデモ（既定は `api`=気象庁アメダス実測。実データ取得には Functions が必要なので `npx wrangler pages dev .` で起動）
- `functions/api/[[route]].js` Workers側API（observations=アメダス実況 / series=地点別10分値時系列 実装済み。forecasts・radarは未実装=501）。取得ロジックは `functions/_lib/`
- `js/data/updater.js` ブラウザ側の自動更新（初期10分・5/10/15/30分・一時停止/再開・多重実行防止・失敗時は前回データ保持。LIVE MAPの観測値のみ対象）
- `js/ui/` 各画面。`js/data/storage.js` 独自予測・イベント保存（localStorage）

## 注意
デモデータは全て `DEMO` 表示。実測値ではありません。

## 降雪イベント記録（D1 + Cron Worker）
ブラウザを閉じても記録を続けるため、イベントと観測記録はサーバー側（Cloudflare D1）に保存し、別Worker（`recorder/`）が10分ごとに気象庁データを取得して書き込みます（Pages Functions には Cron が無いため）。`?source=demo` はサーバーへ何も送らず、記録もしません。

セットアップ（初回のみ）:
1. `npx wrangler d1 create snowcast-events` → 出力された `database_id` を `recorder/wrangler.toml` に記入
2. `cd recorder && npx wrangler d1 migrations apply snowcast-events --remote`
3. `cd recorder && npx wrangler deploy`（Cron `3,13,23,33,43,53 * * * *` が有効になる。反映まで最大15分）
4. Pages プロジェクト → 設定 → Functions で D1 バインディング `DB`（上記DB）を追加し、環境変数（シークレット）`EVENT_ADMIN_TOKEN` に任意の長い文字列を設定して再デプロイ
5. EVENT 画面でイベント宣言（初回のみ管理トークンを入力。この端末の localStorage にだけ保存）

API: `GET /api/events`（一覧・状態） / `POST /api/events`（開始・要トークン） / `POST /api/events/:id/end`（終了・要トークン） / `GET /api/events/:id/records?station=44132&after=<観測時刻ms>&limit=200`（地点別記録。値なしは `null` + `states`）

保存仕様: 1行=1地点×1観測時刻（主キー重複は保存されない）。値のある項目のみ保存し、欠測・品質疑い・静穏・対象外は状態で保存（0にしない）。取得失敗の回は行を作らず、`fail_count` と `last_error` に残す。進行中イベントは同時に1件、7日で自動終了。
無料枠の目安（全183地点・10分間隔）: 約26,400行/日（D1書込み上限 100,000行/日の約26%）・約4MB/日（上限5GB）・Cron 144回/日・D1クエリ最大3回/回。記録間隔は宣言時に20/30/60分へ、`RECORD_TARGET=monitored` で重点監視12地点のみへ減らせます。
検証: `node --no-warnings recorder/test.mjs`（Node 22+）

## 本番デプロイ前の検証手順（Cloudflare 認証が必要。コード・設定ファイルに秘密情報は書かない）
管理トークン: `openssl rand -hex 24` で生成し、Pages のシークレット `EVENT_ADMIN_TOKEN`（ダッシュボード → Pages → 設定 → 環境変数 → 本番、またはローカルは未コミットの `.dev.vars`）にだけ設定。D1 バインディング `DB` も Pages の**本番**環境に追加すること。
1. ローカル（本番に触れない）: `cd recorder && npx wrangler d1 migrations apply snowcast-events --local` → `npx wrangler dev --local`（別端末で `curl "http://localhost:8787/cdn-cgi/local/scheduled"` で Cron を手動実行。古い wrangler は `--test-scheduled` と `/__scheduled`）。実際の気象庁データを取得して `--local` の D1 に保存される。ローカルは CPU 制限を強制しない。
2. 本番 migration: `npx wrangler d1 migrations apply snowcast-events --remote` → `npx wrangler d1 execute snowcast-events --remote --command "SELECT name FROM sqlite_master"`（events / records / events_one_active が出ること）
3. 本番 Worker: `npx wrangler deploy` → 別端末で `npx wrangler tail snowcast-recorder`（ログに `{"status":"idle"}` が10分ごとに出る。`Exceeded CPU` が出たら要対策）
4. 少量の本番テスト: EVENT 画面でイベントを宣言 → Cron を2〜3回（約30分）待つ → すぐ終了。保存は 3回×183行 ≒ 550行のみ。
5. 確認SQL（`wrangler d1 execute snowcast-events --remote --command "..."`）
   - 件数と範囲: `SELECT count(*), count(DISTINCT obs_time), min(obs_time), max(obs_time) FROM records`（count = 地点数 × 観測時刻数 になっていること。主キーにより重複は入らない）
   - 失敗回の確認: `SELECT run_count, fail_count, last_status, last_error FROM events ORDER BY started_at DESC LIMIT 1`
   - 値の異常（0埋めや欠測の数値化が無いか）: `SELECT station_id, d, s FROM records WHERE json_extract(s,'$.temp') IN ('missing','not_observed') AND json_extract(d,'$.temp') IS NOT NULL`（0件であること）
6. CPU 時間: ダッシュボード → Workers & Pages → snowcast-recorder → Metrics の「CPU time」(p50/p99)。無料枠の上限は1回 10ms。`wrangler tail` の outcome が `Exceeded CPU Limit` なら超過。
7. テストデータの削除: `DELETE FROM records WHERE event_id = '<テストのイベントID>'; DELETE FROM events WHERE id = '<テストのイベントID>';`（`GET /api/events` で ID を確認）
