# CLI の使い方

`drone-path` CLI では飛行経路の地図動画を作成し、経路やキーフレームを出力できます。ローカル録画の索引作成と検索、動画編集用マーカーの出力、AI エージェント用 MCP サーバーの起動にも使えます。

## クイックスタート

### 地図オーバーレイと飛行経路

```sh
# 既定の設定で録画を処理（out/flight_map.mp4 に保存）
drone-path "flight.mp4"

# 方位、高度、速度付きの地形図
drone-path "flight.mp4" --style topo --hud heading,alt,speed

# 軌跡色を指定（RGB または RGBA の 16 進数、先頭の # は任意）
drone-path "flight.mp4" --trail-color e63946
drone-path "flight.mp4" --style topo --trail-color "#e63946cc"

# 動画とともに GPX を出力
drone-path "flight.mp4" --track-out "flight.gpx"
```

### 指定したキーフレームを抽出

```sh
# 2.5 秒とフレーム 90 の JPEG を最大幅 640 px で抽出し JSON で報告
drone-path extract-frame "flight.mp4" --at 2.5,f90 --max-width 640 --json
```

### 空間アーカイブをスキャンして検索

```sh
# フォルダーを再帰的に登録
drone-path archive scan /path/to/footage --recurse --json

# 全登録クリップを表示
drone-path archive list

# 滑らかな滑空ショットを滑らかさ順に検索
drone-path archive list --segment-type smooth-glide --min-smoothness 0.8 --json

# 該当クリップをフライトにまとめる
drone-path archive list --group-by flight

# 座標から 250 m 以内を通過したかその地点を撮影した録画を検索
drone-path archive near 46.62,14.31 --radius 250 --include-gaze

# 地点が映る連続区間を中央に近い順に検索
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# 録画全体の鮮明度を分析（既定は毎秒 1 件）
drone-path archive analyze-sharpness "flight.mp4" --json

# 保存した鮮明度をオフラインで検索または全件 NDJSON で出力
drone-path archive sharpness "flight.mp4" --start-sec 5 --end-sec 20 --json
drone-path archive sharpness "flight.mp4" --ndjson
```

### 編集用マーカー・地図・複数の経路を出力

```sh
# 滑空区間を DaVinci Resolve CSV マーカーに出力
drone-path archive export-markers shots.csv --segment-type smooth-glide

# 撮影範囲付きの単独 HTML 地図を出力
drone-path archive export-map flights.html --include-gaze

# オンライン録画の経路を GeoJSON にまとめる
drone-path archive export-tracks flights.geojson --status online
```

### 標準入出力で MCP サーバーを起動

```sh
# 標準入出力でアーカイブ、テレメトリ、画像抽出、マーカー、動画作成ツールを提供
drone-path mcp --allow-root /path/to/footage
```

## 出力例

いずれも同じ録画のフレームです。

![元の録画に映る紅葉の森と山並み](../../images/example-source-frame.jpg)

*以下の例で使用する元の録画です。*

![衛星地図に伸びる軌跡と方位矢印](../../images/example-map-satellite.jpg)

*既定の設定（`drone-path "flight.mp4"`）では衛星地図に伸びる軌跡と方位矢印を表示します。*

![方位、高度、速度を表示した地形図](../../images/example-map-topo-hud.jpg)

*`--style topo --hud heading,alt,speed` で地形図に方位、高度、速度を表示します。*

矢印は CAM メタデータ（DVTM）に機体のヨー角があればそれを使い、なければ経路から方位を計算します。

## 飛行経路の動画を作成

```sh
drone-path <inputs...> [options]
```

`<inputs...>` に `.mp4` ファイルやフォルダーを指定します。フォルダー内の `*.mp4` を検索し、`--recurse` でサブフォルダーも対象にします。録画ごとに処理し、既定では `out/` に `<basename>_map.mp4` として保存します。

| 主なオプション | 用途 |
| --- | --- |
| `--out-dir <dir>`, `--out-suffix <suffix>` | 出力先（`out`）とファイル名の接尾辞（`_map`） |
| `--style <name>`, `--trail-color <hex>` | 地図（`satellite` または `topo`）と RGB/RGBA の軌跡色 |
| `--view <mode>`, `--zoom <n>`, `--zoom-out <n>` | カメラモード（`follow` または `overview`）と表示倍率 |
| `--hud <list>`, `--heading-format <format>` | カンマ区切りの表示項目（`heading,alt,speed`）または `none` と方位形式（`arrow` または `degrees`） |
| `--codec <name>`, `--quality <level>`, `--preset <name>` | エンコーダー（`h264`/`h265`）、画質、速度プリセット |
| `--track-out <file>` | 動画とともに `.gpx`、`.geojson`、`.kml`、`.kmz`、`.json` のいずれかを出力 |
| `--recurse`, `--skip-existing`, `--json`, `-q, --quiet` | 再帰検索、既存出力のスキップ、NDJSON の要約、標準エラー出力の抑制 |
| `--config <path>` | 指定した `.dronepath.json` を読み込む |

選んだカメラモードは録画全体に適用されます。

概要は `npx drone-path --help` で表示できます。全オプションと設定キーは [CLI と設定のリファレンス](cli-reference.md)、保存と優先順位は[設定ファイル](config-file.md)をご覧ください。

## 経路の出力

`--track-out <file>` で動画とともに飛行経路を出力します。拡張子で形式が決まります。

| 拡張子 | 形式 | 対応アプリ |
| --- | --- | --- |
| `.gpx` | GPX 1.1 経路 | Google Earth、QGIS など多くの地図ツール |
| `.geojson` | GeoJSON `MultiLineString` 地物 | QGIS、ウェブ地図 |
| `.kml` | KML 2.2 | Google Earth |
| `.kmz` | 圧縮 KML（同じ文書を `doc.kml` として格納） | Google Earth |
| `.json` | 後述のテレメトリ文書 | 本ツール群 |

ほかの拡張子はエラーになります。対象は 1 録画に限り、`--skip-existing` でスキップした場合は出力しません。常に録画全体を対象とし、`.kmz` を含め CLI とデスクトップ、同じ入力での再実行の結果はバイト単位で一致します。

- **頂点**は GPS 測位点ごとに 1 つです。補間や欠測区間の接続はせず、区間ごとに GPX は `<trkseg>`、GeoJSON は `MultiLineString` 内の線、KML は目印を 1 つ作ります。
- **高度**は平均海面からのメートル値です。CAM の `AbsoluteAltitude`、次に GPS 高度を使い、離陸地点からの相対高度は使いません。GPX の `<ele>`、GeoJSON の第 3 座標、KML の各座標に記録します。高度がない頂点では GPX は `<ele>` を省略し、GeoJSON は 2 要素、KML は `0` として目印を地面に固定します（`clampToGround`）。全頂点に高度があれば `absolute` です。
- **時刻**は信頼できる UTC がある場合だけ記録します。現在の DJI データでは CAM の時刻は電源投入後のミリ秒で、`.SRT` の時刻にはタイムゾーンがないため出力しません。信頼できる UTC があれば GPX に `<time>`、GeoJSON に QGIS 方式の `coordinateProperties.times` が付き、KML は区間ごとに `LineString` から時刻付き `gx:Track` に変わり Google Earth で飛行を再現できます。
- **頂点ごとの速度や方位**などの詳細には `.json` を使います。

## テレメトリ JSON の出力

`--track-out <file>.json` で動画とともにフレーム単位の生データを 1 つの JSON 文書に出力します。

- スキーマヘッダーに宣言された proto スキーマ、データ源、方位モード、フレーム数、ジンバル機器の定数を記録します。
- 元の各フレームに 1 件ずつ、取得できた時刻、位置、高度、機体とジンバルの姿勢、方位、露出値を記録します。

データ源にない値は `null` にせずキーを省略します。proto3 のゼロ省略で欠けた姿勢値は `0.0` です。例外の `headingDeg` には地図の矢印と同じ補完済みの方位が入り、`headingSource` が機体のヨー角か経路由来かを示します。

文書はリポジトリの `docs/telemetry-json.schema.json` に従います。`SensorTemperature` と意味が未解明の DVTM 項目は除外します。対象は 1 録画全体で、`--skip-existing` によるスキップ時は出力しません。

`--telemetry-json <file>` は `--track-out <file>.json` の非推奨の別名です。同一バイト列を出力しますが、将来の廃止を警告します。同じ設定として扱うため、コマンドライン、設定ファイル、または両方に分けて併記するとエラーになります。

**`--json`** はスクリプト向けに録画ごとの要約を標準出力に NDJSON で 1 行ずつ書きます。テレメトリをファイルに保存する `--track-out data.json` と併用できます。

## extract-frame

```sh
drone-path extract-frame <video> --at <specs> [options]
```

地図動画を作成せず、1 つの録画から指定の JPEG キーフレームと最寄りのテレメトリを抽出します。

| オプション | 説明 |
| --- | --- |
| `--at <specs>` | 必須。秒（`2.5`、`2.5s`）または 0 始まりのフレーム（`f90`、`frame:90`）をカンマで区切ります。 |
| `--max-width <px>` | 最大幅をピクセル単位で指定します。縦横比を保ち JPEG の高さは偶数にします。 |
| `--out-dir <dir>` | 出力先。既定は元動画のフォルダーです。 |
| `--sharpness` | 各フレームの輝度から鮮明度を分析します。既定は無効です。 |
| `--ffmpeg <path>` | `ffmpeg` 実行ファイルのパス |
| `--ffprobe <path>` | `ffprobe` 実行ファイルのパス |
| `--json` | 抽出結果の JSON 配列を標準出力に書きます。 |

- **位置指定** — 秒は `[0, duration]`、フレームは `[0, frames - 1]` の範囲です。高速シーク（`-i` の前に `-ss`）で先行 GOP の復号を省き、`<stem>_f<frame>_<ms>ms.jpg` に保存します。
- **出力** — `--json` がなければ標準出力に各画像の `<path> (frame <n>, <t>s, <w>x<h>)`（`--sharpness` では `, sharpness <score> (edge coverage <pct>%)` を追加）、標準エラー出力に合計件数を書きます。JSON の各項目は `path`、`tSec`、`frame`、`width`、`height` と `telemetry`（`lat`、`lon`、`altRelM`、`altAbsM`、`speedMps`、`headingDeg`、`gimbalPitchDeg`、`gimbalYawDeg`、`iso`、`shutterTime`、テレメトリがなければ `null`）を含みます。
- **鮮明度の評価** — `extract-frame --sharpness` と MCP の `clip_extract_keyframes`（`sharpness: true`）は既定では無効の分析を有効にします。JPEG 圧縮前の復号済みグレースケール輝度を幅 640 px に変換して共通の `ffmpeg-blurdetect`（`version: "1"`）で分析するため、圧縮の影響を受けず解像度が異なっても比較できます。各項目に `sharpness: { sharpnessScore, edgeCoverage, analyzer }` が付きます。
  - `sharpnessScore`（`number | null`、`(0, 100]`）は `100 / (1 + blurWidth / 4)` で、大きいほど鮮明です。同じショットや似た場面の候補を順位付けできます。
  - `edgeCoverage`（`number`、`[0, 1]`）は幅 640 px の画像で評価可能な輪郭の割合です。晴天の空、穏やかな水面、暗い画像などでは低くなります。
  - `edgeCoverage < 0.002` で輪郭が不足する場合や FFmpeg の `blurdetect` が有効なぼけ幅を返さない場合は `sharpnessScore` が `null` になります。

## contact-sheet

```sh
drone-path contact-sheet <video> [options]
```

録画全体または指定区間から、タイルごとの高速入力シーク（`-i` の前に `-ss`）で動画全体を復号せずに JPEG コンタクトシートを生成します。

| オプション | 説明 |
| --- | --- |
| `--from <sec>` | 区間の開始時刻を秒で指定（`2.5`、`2.5s`。既定は `0`）。 |
| `--to <sec>` | 区間の終了時刻を秒で指定（`15`、`15s`。既定は録画の全長）。 |
| `--cols <n>` | グリッドの列数（`1`–`20`、既定 `4`）。 |
| `--rows <n>` | グリッドの行数（`1`–`20`、既定 `3`）。 |
| `--tile-width <px>` | 1 タイルの幅（ピクセル）。縦横比を保ち高さを偶数にします（既定 `480`）。 |
| `--no-timestamps` | タイルへの時刻ラベル（`MM:SS.d`）焼き込みを無効にします。 |
| `--out <path>` | 出力 JPEG の明示パス（既定は `<stem>_sheet.jpg`、区間指定時は `<stem>_sheet_<from>-<to>.jpg`）。 |
| `--ffmpeg <path>` | `ffmpeg` 実行ファイルのパス |
| `--ffprobe <path>` | `ffprobe` 実行ファイルのパス |
| `--json` | コンタクトシートのメタデータ JSON オブジェクトを標準出力に書きます。 |

- **サンプリングと出力** — 録画全体または `[fromSec, toSec]` から均等に `cols * rows` 個の時刻を左から右・上から下の順で抽出します。`--json` なしでは標準出力に `<path> (<w>x<h>, <cols>x<rows>, <from>s-<to>s)`、標準エラー出力に要約を出します。`--json` では `{ videoPath, path, width, height, cols, rows, fromSec, toSec, tiles: [{ index, row, col, tSec, frame }] }` を出力します。

## 空間アーカイブ

### 録画ライブラリのスキャン

```sh
drone-path archive scan <dirs...> [options]
```

| オプション | 説明 |
| --- | --- |
| `--recurse` | `<dirs...>` のサブフォルダーを含めます。 |
| `--prune` | 対象フォルダーで見つからない録画を索引から削除します。 |
| `--archive-db <path>` | ユーザー別 SQLite データベースのパスを変更します。 |
| `--json` | パス順にクリップごとに 1 件の JSON を標準出力に書きます（NDJSON）。 |

MP4 以外と生成済みの `*_map.mp4` はスキップし、進捗は標準エラー出力に書きます。

- **保存先** — Windows は `%LOCALAPPDATA%/drone-path/archive.sqlite`、macOS は `~/Library/Application Support/drone-path/archive.sqlite`、Linux は `$XDG_DATA_HOME/drone-path/archive.sqlite`（既定は `~/.local/share/drone-path/archive.sqlite`）です。
- **差分更新** — 録画と付随する `.SRT` が変わらなければ登録情報を再利用し、前回失敗したものを再試行します。見つからない録画は `offline` として残り、再接続後に同じフォルダーをスキャンすると `online` に戻ります。`--prune` では対象内の見つからない録画を削除します。
- **登録内容** — 正規化パス、サイズ、更新時刻、動画情報、状態（`ok`、`no-telemetry`、`no-gps`、`error`）を記録します。`cameraCreationTime` は元の未検証のカメラタグです。GPS があれば外接矩形、概要経路（最大 60 頂点）、詳細経路（最大 500 頂点）、約 1 秒ごとの測位点（クリップ内の `tSec` 付き）、推定撮影範囲（DVTM）、動きで分けたショットを保存します。

### 録画ライブラリの検索

```sh
drone-path archive list [options]
drone-path archive near <lat,lon> [options]
drone-path archive shots-at <lat,lon> [options]
```

`drone-path archive list` のオプション

| オプション | 説明 |
| --- | --- |
| `--in-bbox <s,w,n,e>` | 外接矩形が指定範囲に接する録画を含めます。西端が東端より大きければ経度 180 度をまたぎます。 |
| `--after <date>` | カメラの日時が `<date>` 以降 |
| `--before <date>` | カメラの日時が `<date>` より前 |
| `--min-dist <m>` | GPS 経路の最短距離（メートル） |
| `--status <state>` | `online` または `offline` に限定 |
| `--segment-type <type>` | 動きの種類（`takeoff`、`landing`、`hover`、`smooth-glide`、`orbit`、`gimbal-reveal`、`reposition`） |
| `--min-smoothness <score>` | 滑らかさが `<score>`（`0`～`1`）以上の区間 |
| `--tag <tag>` | 大文字小文字を区別せず完全一致。複数指定すると全タグが必要です。 |
| `--group-by flight` | 一致したクリップを録画順に推定フライトにまとめます。 |
| `--archive-db <path>` | ユーザー別 SQLite のパスを変更 |
| `--json` | 標準出力に JSON 配列を出力。一致なしなら `[]` |

`drone-path archive near <lat,lon>` のオプション

| オプション | 説明 |
| --- | --- |
| `--radius <m>` | 検索半径（メートル、既定 `100`） |
| `--include-gaze` | 推定した地上撮影範囲に地点が入るクリップも含めます。 |
| `--tag <tag>` | 大文字小文字を区別せず完全一致。複数指定すると全タグが必要です。 |
| `--archive-db <path>` | ユーザー別 SQLite のパスを変更 |
| `--json` | 標準出力に JSON 配列を出力。一致なしなら `[]` |

`drone-path archive shots-at <lat,lon>` のオプション

| オプション | 説明 |
| --- | --- |
| `--min-duration <sec>` | 連続ショットの最短時間（秒） |
| `--status <state>` | `online` または `offline` に限定 |
| `--segment-type <type>` | 動きの種類（`takeoff`、`landing`、`hover`、`smooth-glide`、`orbit`、`gimbal-reveal`、`reposition`） |
| `--min-smoothness <score>` | 滑らかさが `<score>`（`0`～`1`）以上の区間 |
| `--sort <order>` | `duration`（既定、長い順）、`smoothness`（高い順）、`closest-to-center`（`meanCenterDistancePct` が小さい順） |
| `--tag <tag>` | 大文字小文字を区別せず完全一致。複数指定すると全タグが必要です。 |
| `--archive-db <path>` | ユーザー別 SQLite のパスを変更 |
| `--json` | 標準出力に JSON 配列を出力。一致なしなら `[]` |

- **日時** — `--after` と `--before` は UTC の午前 0 時を表す `YYYY-MM-DD` またはタイムゾーン付き ISO 時刻を受け付けます。タイムゾーン付きの `cameraCreationTime` だけを比較し、更新時刻やタイムゾーンのない現地時刻は使いません。
- **フライトの推定** — `--group-by flight` は同じフォルダーの DJI 連番、タイムゾーン付き日時、GPS 端点の近さから推定します。45 秒を超える間隔で分割し、4 GB の分割上限付近では時刻と位置が連続すれば結合します。JSON は `{ flightId, clips }` の形式です。各クリップの `splitFromKey` は直前の正規化パスキー（Windows では小文字）または `null` です。
- **動きによる区分** — `--group-by flight` なしで `--segment-type` または `--min-smoothness` を指定すると `archive list` はショット単位で滑らかさ（`0`～ `1`）順に種類、`startSec`～`endSec`、滑らかさ、露出の安定性を返します。
- **近接と撮影範囲** — `archive near` は `-33.86,151.21` など負の座標にも対応し、オフラインも含めて最短距離順に返します。経路の一致では `matchType: "track"` と同じ連続 GPS 区間内で補間した `tSec` を返します。`--include-gaze` で DVTM の推定撮影範囲に入る場合は `matchType: "gaze"`、`distanceM: 0`、最初に一致した標本の `tSec` を返します。約 1 秒ごとに NED のジンバルヨー角から平地で水平 75°、垂直 50° と推定し、地形、ズーム、レンズのクロップは考慮しません。SRT のみでは経路だけが対象です。旧 DVTM 記録は元動画を接続して再スキャンし、撮影範囲とショットを追加してください。
- **連続ショット** — `archive shots-at` は `<lat,lon>` が映る連続区間をすべて検索します。画面外、`1.5 s` を超える欠測、テレメトリの中断、動きの区切りで分割します。`-33.86,151.21` のような指定も可能です。
  - `startSec`、`endSec`、`durationSec` はクリップ先頭からの開始・終了時刻と長さ（`s`）です。
  - `motionType`、`smoothness` は動きの種類と滑らかさ（`0`～`1`）です。
  - `meanCenterDistancePct`（`number | null`）は中心からの平均距離（中央 `0`、端 `100`）です。カメラ情報がなければ `null` です。
  - `framingStability`（`number | null`）は正規化した画面上の 2 次元位置の分散による安定度 `(0, 1]`（`1` が安定）です。カメラ情報がなければ `null` です。
  - `closestSampleTimeSec`（`number | null`）は画面内で最も中央に近い標本のクリップ内時刻（`s`）です。オンラインなら `drone-path extract-frame <video> --at <closestSampleTimeSec>` に直接渡せます。
  - `clip`、`clipKey`、`availability` は録画情報、キー、`online` / `offline` の状態です。
- **推定の限界** — 構図は約 1 Hz の DVTM ピンホール投影（離陸地点からの `altRel`、平地、画角 `75° × 50°`、NED ジンバル姿勢）で推定します。地形や障害物による遮蔽、光学・デジタルズーム、クロップ、標本間の 1 秒未満の動きは扱いません。`.SRT` のみでは一致しません。カメラ情報のない旧 DVTM でも範囲は照合できますが `meanCenterDistancePct`、`framingStability`、`closestSampleTimeSec` は `null` で `closest-to-center` では最後になります。SQLite だけで検索でき、オフライン録画も `availability: "offline"` で返ります。

```sh
# 4 秒以上の滑らかな区間を中央に近い順に比較
drone-path archive shots-at 46.7554,14.4532 --min-duration 4 --min-smoothness 0.8 --sort closest-to-center --json

# 結果の closestSampleTimeSec で画像を抽出（オンライン録画が必要）
drone-path extract-frame "/footage/pier.mp4" --at 30 --json
```

### 録画のタグ付け

```sh
drone-path archive tag add "/footage/DJI_0001.MP4" Castle "Golden hour"
drone-path archive list --tag castle --tag "golden hour" --json
drone-path archive near 46.62,14.31 --tag castle --json
drone-path archive tag remove "/footage/DJI_0001.MP4" CASTLE
```

ドライブを外していても登録済みのパスを指定できます。両コマンドとも `--archive-db <path>` でデータベースを変更できます。CLI と MCP は同じ[録画のタグ](archive.md#録画のタグ)の規則に従います。CLI の各引数、`--tag` の値、MCP の `tags` の各要素はカンマ区切りにできます。空白を含む CLI 値は引用符で囲みます。`list` と `near` の JSON では全クリップに `tags` 配列があり、未設定なら空です。

### 録画ライブラリの書き出し

```sh
drone-path archive export-markers <out> [options]
drone-path archive export-map <out.html> [options]
drone-path archive export-tracks <out> [options]
```

| オプション | コマンド | 説明 |
| --- | --- | --- |
| `--in-bbox`, `--after`, `--before`, `--min-dist`, `--status`, `--segment-type`, `--min-smoothness` | 全 3 種 | `archive list` と同じクリップとショットの条件 |
| `--archive-db <path>` | 全 3 種 | ユーザー別 SQLite のパスを変更 |
| `--redact-launch <m>` | `export-map`, `export-tracks` | 各フライトの索引上の最初と最後の測位点から `<m>` メートル以内の経路を除外 |
| `--include-gaze` | `export-map` | 推定撮影範囲を HTML 地図に追加 |
| `--offline` | `export-map` | オンライン背景地図を省きタイル要求を遮断 |

- **編集用マーカー**（`export-markers`） — 一致したショットを DaVinci Resolve CSV（`.csv`）または Final Cut Pro XML 1.10（`.fcpxml`）に出力します。CSV は SMPTE タイムコード（`#,Clip Name,In,Out,Duration,Marker Color,Marker Name,Notes`）を使い、数式の挿入を防ぐエスケープを行います。FCPXML 1.10 は `<asset-clip>` に `<marker>`、素材の `file://` URL、有理数のフレーム時間を使います。
- **HTML 地図**（`export-map`） — 選択した経路を推定フライトごとに色分けした単独の `.html` を作成します。初期表示は OpenTopoMap で、レイヤーから **Esri imagery** または **No basemap** を選べます。Esri には **Location services > Basemaps > Static basemap tiles** 権限のある [ArcGIS API キー](https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/)が必要です。ローカルファイルは HTTP リファラーを送らないため、制限付きキーでは許可された HTTP(S) オリジンから配信します。地図で入力したキーはタイル要求とともに Esri に送られ、再読み込み後は再入力が必要です。オンラインでは閲覧範囲の要求が提供元に届きます。`--offline` なら初回から要求を行わず、経路や出力した撮影範囲は表示されます。
- **経路の結合**（`export-tracks`） — `.gpx`、`.geojson`、`.kml`、`.kmz` にフライトと区間を保ち経度 180 度で分割して出力します。索引は簡略経路と相対時刻を保存するため、絶対高度と UTC 時刻は省きます。
- **離陸地点周辺の非表示**（`--redact-launch <m>`） — 絞り込みで最初や最後の録画が外れてもフライト全体の登録端点を使います。正の半径では HTML の撮影範囲と録画名も省きます。索引は変わりません。離陸後の録画開始や着陸前の停止では残った経路から飛行場所がわかる場合があります。

### 鮮明度

通常の `archive scan` では分析しません。`archive analyze-sharpness` で録画ごとに分析し、`archive sharpness` でオフラインでも保存済みの推移を取得できます。

```sh
drone-path archive analyze-sharpness <video> [options]
drone-path archive sharpness <video> [options]
```

`drone-path archive analyze-sharpness <video>` のオプション

| オプション | 説明 |
| --- | --- |
| `--mode <mode>` | `sampled`（既定、`stride = Math.max(1, Math.round(fps))` で毎秒 1 件）または `every-frame`（`stride = 1`） |
| `--analysis-width <px>` | 輝度分析の幅（ピクセル、既定 `640`） |
| `--min-edge-coverage <ratio>` | 輪郭の最低比率 `[0, 1]`（既定 `0.002`）。未満では `sharpnessScore` が `null` |
| `--force` | キャッシュが一致しても再分析 |
| `--ffmpeg <path>` | `ffmpeg` 実行ファイルのパス |
| `--ffprobe <path>` | `ffprobe` 実行ファイルのパス |
| `--archive-db <path>` | ユーザー別 SQLite のパスを変更 |
| `--json` | 分析概要の JSON オブジェクトを標準出力に書き込み |

`drone-path archive sharpness <video>` のオプション

| オプション | 説明 |
| --- | --- |
| `--mode <mode>` | `sampled` または `every-frame` の最新結果に限定 |
| `--start-sec <sec>` | クリップ内の開始秒（含む） |
| `--end-sec <sec>` | クリップ内の終了秒（含む） |
| `--limit <n>` | 最大件数（`1`～`2000`、既定 `200`） |
| `--offset <n>` | ページの開始位置（既定 `0`） |
| `--ndjson` | 一致する全件を NDJSON で標準出力に書き込み |
| `--out <file>` | 一致する全件を NDJSON でファイルに保存。既定では既存ファイルや索引を上書きしません。 |
| `--overwrite` | 既存の `--out` ファイルの上書きを許可 |
| `--archive-db <path>` | ユーザー別 SQLite のパスを変更 |
| `--json` | 件数制限付きの JSON オブジェクトを標準出力に書き込み |

- **キャッシュ** — SQLite では正規化パス、動画の `size` と `mtimeMs`、分析方式と版（`ffmpeg-blurdetect` v1）、設定（`mode`、`stride`、`analysisWidth`、`minEdgeCoverage`）をキーにします。一致すれば FFmpeg を起動せず再利用します（`cached: true`）。FFmpeg 終了後に 1 トランザクションで保存するため、中断やキャンセルで途中のデータは残りません。
- **オフライン検索と NDJSON** — 各標本は `frameIndex`（0 始まり）、クリップ内の `tSec`、`sharpnessScore`（`number | null`）、`edgeCoverage` を持ち、同じ設定とフレームの `extract-frame --sharpness` と一致します。ドライブを外しても検索できます（`availability: "offline"`）。ページ単位なら `--limit` と `--offset`、全件なら `--ndjson` または `--out <file>` を使います。

## MCP サーバー

```sh
drone-path mcp --allow-root <dir...> [--archive-db <path>]
```

`stdin` と `stdout` で JSON-RPC 2.0 の Model Context Protocol（MCP）サーバーを起動します。診断はすべて `stderr` に送ります。

| オプション・環境変数 | 条件 | 説明 |
| --- | --- | --- |
| `--allow-root <dir...>` | 必須 | 実在するディレクトリを 1 つ以上指定し、全ツールのファイルとフォルダーの入出力を制限します。 |
| `--archive-db <path>` | 任意 | ユーザー別 SQLite のパスを変更します。 |
| `DRONE_PATH_MCP_ALLOW_OVERWRITE` | 環境変数（`1` または `true`） | `export_markers` と `render_map_video` に既存出力の上書きを許可します。既定は禁止です。 |

**パスの制限** — 許可ルートを realpath で正規化し、検出した録画や出力予定先も含めてシンボリックリンクと `..` の解決後に全入出力パスを検証します。検索結果は許可範囲内に限定されます。SQLite 本体と `-wal`、`-shm`、`-journal` は上書きできません。`export_markers` と `render_map_video` は `DRONE_PATH_MCP_ALLOW_OVERWRITE=1`（または `true`）のときだけ上書きできます。`archive_get_sharpness` の `outPath` では常に禁止です。`render_map_video` は 1 回につき最大 10 録画です。MCP ログでは絶対パスを伏せます。

| ツール | 用途 | 主な引数 |
| --- | --- | --- |
| `archive_scan` | MP4 フォルダーを登録し状態別件数と結果の 1 ページを返す | `dirs`, `recurse?`, `prune?`, `limit?` (1–1000, 既定 100), `offset?` |
| `archive_list_clips` | 一致する録画をページ単位で表示 | `bbox?`, `after?`/`afterMs?`, `before?`/`beforeMs?`, `minDistanceM?`, `availability?`, `segmentType?`, `minSmoothness?`, `tags?`, `limit?` (1–1000, 既定 100), `offset?` |
| `archive_list_flights` | 一致する録画を推定フライトごとにページ表示 | 次と同じ条件 `archive_list_clips`, `limit?` (フライト数, 1–1000, 既定 100), `offset?` |
| `archive_find_at_point` | 座標の近くを通過または撮影した録画を検索 | `lat`, `lon`, `radiusM?`, `includeGaze?` |
| `archive_find_shots_at_point` | 座標が映る連続区間を検索 | `lat`, `lon`, `minDurationSec?`, `segmentType?`, `minSmoothness?`, `sortBy?` (`duration` \| `smoothness` \| `closest-to-center`), `availability?`, `tags?`, `limit?` (1–1000, 既定 100), `offset?` |
| `archive_list_segments` | 動きで分けた区間を滑らかさ順にページ表示 | 次と同じ条件 `archive_list_clips`, `limit?` (区間数, 1–1000, 既定 100), `offset?` |
| `archive_tag_clip` | 登録録画にタグを追加 | `clipPath`, `tags` (空でない文字列配列) |
| `archive_untag_clip` | 登録録画からタグを削除 | `clipPath`, `tags` (空でない文字列配列) |
| `archive_analyze_sharpness` | 録画全体の鮮明度を分析し SQLite に保存 | `videoPath`, `mode?` (`sampled` \| `every-frame`), `analysisWidth?`, `minEdgeCoverage?`, `force?` |
| `archive_get_sharpness` | 保存した鮮明度をオフラインで件数指定して取得または全件 NDJSON 出力 | `videoPath`, `mode?`, `startSec?`, `endSec?`, `limit?` (1–2000, 既定 200), `offset?`, `outPath?` |
| `clip_get_telemetry` | 録画のテレメトリ概要、ショット、経路標本を取得 | `videoPath`, `includeSamples?`, `maxSamples?` (1–2000, 既定 100) |
| `clip_extract_keyframes` | JPEG、テレメトリ、任意の鮮明度を抽出 | `videoPath`, `at` (文字列または配列), `maxWidth?`, `outDir?`, `sharpness?` |
| `clip_extract_contact_sheet` | 任意の時刻ラベルとタイル別メタデータ付き JPEG コンタクトシートを生成 | `videoPath`, `fromSec?`, `toSec?`, `cols?`, `rows?`, `tileWidth?`, `timestamps?`, `outPath?` |
| `export_markers` | 指定区間や検索条件から DaVinci Resolve CSV または FCPXML マーカーを出力 | `outputPath`, `ranges?` または `filters?` |
| `render_map_video` | 飛行経路の地図動画と任意の経路ファイルを出力 | `inputs`, `outDir?`, `outSuffix?`, `width?`, `height?`, `style?`, `view?`/`camera?`, `zoom?`, `zoomOut?`, `introSec?` (非推奨), `outroSec?` (非推奨), `trailColor?`, `hud?`, `codec?`, `quality?`, `preset?`, `trackOut?`, `skipExisting?`, `recurse?` |

- **結果** — 成功時は `structuredContent` に完全な結果が入り、テキストにはスカラー値と配列長を 1 行に要約します。`archive_scan`、`archive_list_clips`、`archive_list_flights`、`archive_find_at_point`、`archive_find_shots_at_point`、`archive_list_segments` は `track` を省略します。経路の標本には `clip_get_telemetry` を使います。このうち `archive_find_at_point` 以外は `total`（総数）、`count`（ページ件数）、`limit`、`offset`、`truncated`（続きの有無）を返します。`archive_scan` の `statuses` には状態（`ok`、`no-telemetry`、`no-gps`、`error`）別の件数も入ります。
- **タグ** — 一覧ツールと `archive_find_shots_at_point` は `tags` の全要素を大文字小文字を区別せず完全一致で照合します。結果には各録画の `tags` が入り、タグ編集後は最新の `{ clipPath, tags }` が返ります。
- **地点のショット検索** — `archive_find_shots_at_point` はオフラインも含め、集計と `limit`/`offset` による抽出の前に `--allow-root` を確認します。範囲外の録画は `total`、`count`、`truncated` に影響しません。`shots` の各要素は [`drone-path archive shots-at`](#録画ライブラリの検索) と同じ項目と単位（`startSec`、`endSec`、`durationSec`、`motionType`、`smoothness`、`meanCenterDistancePct`、`framingStability`、`closestSampleTimeSec`、`availability`、`clipKey`、`track` を除く `clip`）を使います。1 Hz ピンホール推定の制約とオフライン動作も同じです。例えば `archive_find_shots_at_point` に `{ "lat": 46.7554, "lon": 14.4532, "minDurationSec": 4, "minSmoothness": 0.8, "sortBy": "closest-to-center", "limit": 10, "offset": 0 }` を渡し、オンラインの結果の `clip.path` と `closestSampleTimeSec` を `clip_extract_keyframes`（`at: [30]`）に渡して画像を確認します。

`render_map_video` は当面 `introSec` と `outroSec` を受け付けますが無視します。成功結果の `warnings` 配列に無視した引数名が入ります。警告を避けるには両方を省略してください。将来の廃止後は指定するとエラーになります。
