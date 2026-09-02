# Cooling Load Viewer

EnergyPlus の `eplusout.sql` / CSV をドロップして、冷房負荷の時系列・室別ピーク・熱収支・全館空調の系統を見るツールです。

GitHub Pages: https://yurimiyamoto0315-ux.github.io/cooling-load-viewer/

- 期間合計・顕熱/潜熱・時別ピーク・最大日積算
- Heat Balance（取得 / 損失の積み上げ、Peak Hour、Peak Day 24h）
- 供給空気の系統図（Tsupply は顕熱から自動計算）
- Chart.js と sql.js は CDN から読み込みます

## 使い方

ページを開くとバンドル済みの抽出データが読み込まれます。別ケースは `eplusout.sql` をドロップしてください。
