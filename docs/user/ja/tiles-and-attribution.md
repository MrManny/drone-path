# 地図タイルと出典

## 提供元

- `satellite` — Esri World Imagery。Esri の利用制限が適用されます。*Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community*
- `topo` — OpenTopoMap. *© OpenStreetMap contributors, SRTM | Style: © OpenTopoMap (CC-BY-SA)*

## 取得とキャッシュ

出力した地図の各フレームに出典が表示されます。録画の確認中は、現在のレイヤーの出典と **地図のクレジット** ボタンが動画下の再生バーに表示されます。専用の `User-Agent` で毎秒約 2.5 件を取得して永続保存し、失敗したタイルは次回再試行します。
