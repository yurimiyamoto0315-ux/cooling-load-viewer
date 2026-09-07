# Cooling Load Viewer

EnergyPlus の `eplusout.sql` / CSV をドロップして、冷房負荷・ゾーンピーク・熱収支・全館空調の供給風量を見る単一 HTML ツールです。

- 住戸ピークと各室ピーク、同時負荷率、期間 kWh
- Heat Balance (日射・貫流・内部発熱・換気)
- AC 1台 / 2台の系統図と分配風量 (Tsupply は負荷から自動計算)

## 使い方

公開ページを開くか、`index.html` をブラウザで開きます。SQL をドロップすると解析が始まります。

公開ページ: https://yurimiyamoto0315-ux.github.io/cooling-load-viewer/

Chart.js と sql.js は CDN から読みます。
