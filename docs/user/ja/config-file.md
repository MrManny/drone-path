# 設定ファイル

## 検索場所

CLI は作業ディレクトリから親へ順に `.dronepath.json` を検索します。`--config <path>` でファイルを直接指定できます。

アプリは作業ディレクトリを検索せず、ユーザーデータ内の `.dronepath.json` だけを読みます。`LOCALAPPDATA` があれば `%LOCALAPPDATA%/drone-path/`、なければ `~/.cache/drone-path/` です。

## キー

すべて省略可能です。CLI の引数、設定ファイル、[既定値](cli-reference.md)の順で優先されます。リポジトリの `.dronepath.example.json` に現在のレンダリング設定の例があります。

`trailColor` には `--trail-color` と同じ RGB または RGBA の 16 進値を指定します。`null` で地図の色を維持します。廃止された `trail` は使えません。

`trackOut` は `--track-out` に対応し、飛行経路の出力先の拡張子で形式が決まります。旧名 `telemetryJson` は `.json` で終わる `trackOut` と同じ出力ですが、警告が表示され将来削除されます。両方を同時に使うと、ファイルと CLI に分けてもエラーになります。
